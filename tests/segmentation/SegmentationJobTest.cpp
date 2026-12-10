#include "segmentation/SegmentationJob.h"
#include "segmentation/AlignmentSettings.h"
#include "app/UserSettings.h"
#include "ui/project/ProjectStore.h"
#include "segmentation/cloud/CloudAligner.h"
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryFile>
#include <QTemporaryDir>
#include <QtTest>

class SegmentationJobTest : public QObject
{
    Q_OBJECT
private slots:
    /** Checks that a fresh editor shares preferences and credentials across project libraries. */
    void persistentCloudToken()
    {
        QTemporaryDir directory;
        ProjectStore first(directory.filePath("projects-a")), second(directory.filePath("projects-b"));
        UserSettings writer(directory.filePath("preferences.json"));
        SegmentationJob job(first, writer, this);
        job.saveCloudToken("hf_syntheticPersistenceTest");
        QVERIFY(writer.setReadingOption("rate", 1.5));
        UserSettings reader(directory.filePath("preferences.json"));
        SegmentationJob reopened(second, reader, this);
        QVERIFY(reopened.hasCloudToken());
        QCOMPARE(reader.readingOptions().value("rate").toDouble(), 1.5);
        QCOMPARE(reader.cloudToken(), QString("hf_syntheticPersistenceTest"));
    }

    /** Inspects the outgoing multipart request on loopback without uploading user media. */
    void cloudRequest()
    {
        QTcpServer server;
        QVERIFY(server.listen(QHostAddress::LocalHost));
        QTemporaryFile wav;
        QVERIFY(wav.open());
        QCOMPARE(wav.write("fixture-audio"), 13);
        wav.close();
        const auto settings = AlignmentSettings::from({{"model", "Large"}, {"device", "CPU"},
                                                      {"startEarlierMs", 30}, {"endLaterMs", 400}}, "test-token");
        CloudAligner cloud(settings, this, QUrl(QString("http://127.0.0.1:%1/align").arg(server.serverPort())));
        cloud.start(wav.fileName());
        QTRY_VERIFY(server.hasPendingConnections());
        auto *socket = server.nextPendingConnection();
        QByteArray bytes;
        QTRY_VERIFY((bytes += socket->readAll()).contains("400\r\n"));
        QVERIFY(bytes.contains("Authorization: Bearer test-token\r\n"));
        QVERIFY(bytes.contains("fixture-audio"));
        for (auto field : {"model_name\"\r\n\r\nLarge", "device\"\r\n\r\nCPU",
                           "pad_left_ms\"\r\n\r\n30", "pad_right_ms\"\r\n\r\n400"})
            QVERIFY2(bytes.contains(field), field);
        cloud.cancel();
    }

    /** Checks provider padding, optional gap filling, and unchanged absolute word times. */
    void alignmentSettings()
    {
        const auto defaults = AlignmentSettings::from({});
        QCOMPARE(defaults.model, QString("Base"));
        QCOMPARE(defaults.device, QString("GPU"));
        QCOMPARE(defaults.startEarlierMs, 100);
        QCOMPARE(defaults.endLaterMs, 200);
        const QVariantList words{QVariantMap{{"startUs", 50}, {"endUs", 100}}};
        const QVariantList cues{QVariantMap{{"inUs", 500000}, {"outUs", 1000000}, {"words", words}},
                                QVariantMap{{"inUs", 2000000}, {"outUs", 3000000}}};
        QCOMPARE(defaults.timed(cues, false, 3000000), cues);
        const auto custom = AlignmentSettings::from({{"model", "Large"}, {"device", "CPU"}, {"keepVisible", true}});
        QCOMPARE(custom.model, QString("Large"));
        QCOMPARE(custom.device, QString("CPU"));
        const auto cloud = custom.timed(cues, false, 3000000);
        QCOMPARE(cloud[0].toMap().value("outUs").toLongLong(), 2000000);
        QCOMPARE(cloud[0].toMap().value("words").toList(), words);
        const auto local = custom.timed(cues, true, 3000000);
        QCOMPARE(local[0].toMap().value("inUs").toLongLong(), 400000);
        QCOMPARE(local[0].toMap().value("outUs").toLongLong(), 1900000);
        QCOMPARE(local[1].toMap().value("outUs").toLongLong(), 3000000);
        QCOMPARE(local[0].toMap().value("words").toList()[0].toMap().value("startUs").toLongLong(), 100050);
    }

    /** Verifies that an empty mix never reaches inference and a canceled mix stays canceled. */
    void emptyAndCanceled()
    {
        QTemporaryDir library;
        ProjectStore store(library.path());
        QVERIFY(store.createProject("Empty", "recitation", "landscape", "notSet"));
        UserSettings settings(library.filePath("preferences.json"));
        SegmentationJob job(store, settings, this);
        job.start(false);
        QTRY_COMPARE(job.stage(), QString("error"));
        QVERIFY(!job.message().isEmpty());
        job.start(false);
        QVERIFY(store.setSegmentationMode("manual"));
        QCOMPARE(job.stage(), QString("mixing"));
        job.cancel();
        QCoreApplication::processEvents();
        QCOMPARE(job.stage(), QString("idle"));
        QVERIFY(!job.apply());
        QVERIFY(store.setTrackLocked(store.currentProject().value("quranTrackId").toString(), true));
        job.start(false);
        QCOMPARE(job.stage(), QString("error"));
        QCOMPARE(job.message(), qtTrId("editor.subtitle.quranTrackUnavailable"));
    }

    /** Exercises import, mix, inference, review, persistence and undo with an opted-in audio file. */
    void recordedRecitation()
    {
        const auto audio = qEnvironmentVariable("QC_ALIGNMENT_TEST_AUDIO");
        const auto provider = qEnvironmentVariable("QC_ALIGNMENT_TEST_PROVIDER");
        if (audio.isEmpty() || (provider != "cloud" && provider != "local"))
            QSKIP("Set QC_ALIGNMENT_TEST_AUDIO and QC_ALIGNMENT_TEST_PROVIDER to exercise real inference.");
        QTemporaryDir library;
        ProjectStore store(library.path());
        QVERIFY(store.createProject("Recitation", "recitation", "landscape", "notSet"));
        store.importMedia(QUrl::fromLocalFile(audio));
        QTRY_VERIFY_WITH_TIMEOUT(!store.importing(), 60000);
        const auto assets = store.currentProject().value("assets").toList();
        QVERIFY2(!assets.isEmpty(), qPrintable(store.errorMessage()));
        QVERIFY(store.insertAsset(assets.first().toMap().value("id").toString(), 0));
        const auto before = store.currentProject();
        UserSettings settings(library.filePath("preferences.json"));
        SegmentationJob job(store, settings, this);
        job.start(provider == "local");
        QTRY_VERIFY_WITH_TIMEOUT(job.stage() == "review" || job.stage() == "error", 3600000);
        QVERIFY2(job.stage() == "review", qPrintable(job.message()));
        const auto cues = job.preview();
        QVERIFY(!cues.isEmpty());
        qsizetype wordCount = 0, scored = 0, flagged = 0;
        for (const auto &entry : cues) {
            const auto clip = entry.toMap();
            QCOMPARE(clip.value("text").toString(), store.subtitleText(clip.value("content").toMap()));
            wordCount += clip.value("words").toList().size();
            scored += clip.contains("confidence");
            flagged += clip.contains("reviewIssue");
        }
        QVERIFY(wordCount > 0);
        qInfo() << provider << cues.size() << "cues," << wordCount << "timed words,"
                << scored << "confidence scores," << flagged << "clips to review";
        QVERIFY(job.apply());
        QCOMPARE(store.currentProject().value("clips").toList().size(), before.value("clips").toList().size() + cues.size());
        const auto saved = store.currentProject();
        QVERIFY(store.openProject(before.value("id").toString()));
        QCOMPARE(store.currentProject(), saved);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips"), before.value("clips"));
    }
};
QTEST_MAIN(SegmentationJobTest)
#include "SegmentationJobTest.moc"
