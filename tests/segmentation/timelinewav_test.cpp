#include "segmentation/audio/TimelineWav.h"

#include <QDataStream>
#include <QFile>
#include <QTemporaryDir>
#include <QThread>
#include <QtEndian>
#include <QtTest>
#include <memory>

namespace {

/** Writes a stereo source with a different constant sample value every 100 ms. */
void makeSource(const QString &path)
{
    QFile file(path);
    QVERIFY(file.open(QIODevice::WriteOnly));
    QDataStream out(&file);
    out.setByteOrder(QDataStream::LittleEndian);
    const quint32 bytes = 48000 * 4;
    out.writeRawData("RIFF", 4);
    out << quint32(bytes + 36);
    out.writeRawData("WAVEfmt ", 8);
    out << quint32(16) << quint16(1) << quint16(2) << quint32(48000) << quint32(192000)
        << quint16(4) << quint16(16);
    out.writeRawData("data", 4);
    out << bytes;
    for (int i = 0; i < 48000; ++i) {
        const auto value = qint16((i / 4800 + 1) * 1000);
        out << value << value;
    }
}

/** Builds an occurrence with timeline bounds and a separate source trim. */
QVariantMap clip(const QString &track, qint64 in, qint64 out, qint64 source)
{
    return {{"trackId", track}, {"assetId", "source"}, {"inUs", in}, {"outUs", out}, {"sourceInUs", source}};
}

}

class TimelineWavTest : public QObject
{
    Q_OBJECT

private slots:
    /** Exercises gapless MP3 priming and the container duration used by the timeline. */
    void mixesShortMp3Packets()
    {
        const QString path = QFINDTESTDATA("short-packet.mp3");
        QTemporaryDir directory;
        const auto output = directory.filePath("mix.wav");
        const QVariantMap project{{"tracks", QVariantList{QVariantMap{{"id", "a"}, {"kind", "audio"}}}},
                                  {"clips", QVariantList{clip("a", 0, 235000, 0)}}};
        QString error;
        QVERIFY2(TimelineWav::write(project, {{"source", QUrl::fromLocalFile(path)}}, output, false, error),
                 qPrintable(error));
        QFile wav(output);
        QVERIFY(wav.open(QIODevice::ReadOnly));
        const auto data = wav.readAll();
        QCOMPARE(data.size(), 44 + 3760 * 2);
        QVERIFY(data.sliced(44, 3200 * 2).count('\0') < 3200);
        QCOMPARE(data.last(400 * 2), QByteArray(400 * 2, '\0'));
        auto truncated = project;
        truncated["clips"] = QVariantList{clip("a", 0, 1000000, 0)};
        QVERIFY(!TimelineWav::write(truncated, {{"source", QUrl::fromLocalFile(path)}},
                                    directory.filePath("truncated.wav"), false, error));
    }

    /** Decodes a real file and checks the samples in the uploaded mono WAV. */
    void mixesOnlyEnabledAudioAtProjectTimes()
    {
        QTemporaryDir directory;
        const auto input = directory.filePath("source.wav");
        const auto output = directory.filePath("mix.wav");
        makeSource(input);
        const QVariantList tracks{QVariantMap{{"id", "a"}, {"kind", "audio"}},
                                  QVariantMap{{"id", "b"}, {"kind", "audio"}},
                                  QVariantMap{{"id", "muted"}, {"kind", "audio"}, {"outputEnabled", false}},
                                  QVariantMap{{"id", "image"}, {"kind", "video"}}};
        const QVariantList clips{clip("a", 100000, 400000, 200000), clip("b", 200000, 300000, 500000),
                                 clip("b", 500000, 600000, 0), clip("muted", 0, 700000, 0),
                                 clip("image", 0, 700000, 0)};
        const QVariantMap project{{"tracks", tracks}, {"clips", clips}};
        QString error;
        bool success = false;
        std::unique_ptr<QThread> worker(QThread::create([&] {
            success = TimelineWav::write(project, {{"source", QUrl::fromLocalFile(input)}}, output, false, error);
        }));
        worker->start();
        QTRY_VERIFY_WITH_TIMEOUT(worker->isFinished(), 30000);
        worker->wait();
        QVERIFY2(success, qPrintable(error));
        QFile wav(output);
        QVERIFY(wav.open(QIODevice::ReadOnly));
        const auto data = wav.readAll();
        QCOMPARE(data.first(4), "RIFF");
        QCOMPARE(data.sliced(8, 8), "WAVEfmt ");
        QCOMPARE(qFromLittleEndian<quint16>(data.constData() + 22), 1);
        QCOMPARE(qFromLittleEndian<quint32>(data.constData() + 24), 16000);
        QCOMPARE(data.size(), 44 + 9600 * 2);
        const QList<int> expected{0, 3000, 10000, 5000, 0, 1000};
        for (int i = 0; i < expected.size(); ++i) {
            const auto sample = qFromLittleEndian<qint16>(data.constData() + 44 + (i * 1600 + 800) * 2);
            QVERIFY2(qAbs(sample - expected.at(i)) <= 2, qPrintable(QString::number(sample)));
        }
    }

    /** Failed decoding, absence of audible clips and cancellation preserve an existing destination. */
    void leavesDestinationUntouched()
    {
        QTemporaryDir directory;
        const auto output = directory.filePath("mix.wav");
        QFile file(output);
        QVERIFY(file.open(QIODevice::WriteOnly));
        QCOMPARE(file.write("original"), 8);
        file.close();
        const QVariantMap project{{"tracks", QVariantList{QVariantMap{{"id", "a"}, {"kind", "audio"}}}},
                                  {"clips", QVariantList{clip("a", 0, 100000, 0)}}};
        QString error;
        QVERIFY(!TimelineWav::write({}, {}, output, false, error));
        QVERIFY(!error.isEmpty());
        auto muted = project;
        muted["tracks"] = QVariantList{QVariantMap{{"id", "a"}, {"kind", "audio"}, {"outputEnabled", false}}};
        QVERIFY(!TimelineWav::write(muted, {}, output, false, error));
        QCOMPARE(error, qtTrId("segmentation.noAudio"));
        QVERIFY(!TimelineWav::write(project, {{"source", QUrl::fromLocalFile(directory.filePath("missing"))}},
                                    output, false, error));
        QVERIFY(!error.isEmpty());
        QVERIFY(!TimelineWav::write(project, {}, output, true, error));
        QVERIFY(file.open(QIODevice::ReadOnly));
        QCOMPARE(file.readAll(), "original");
    }
};

QTEST_GUILESS_MAIN(TimelineWavTest)
#include "timelinewav_test.moc"
