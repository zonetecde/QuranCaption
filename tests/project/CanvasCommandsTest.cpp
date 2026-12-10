#include "EditSessionTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void EditSessionTest::offersFirstVideoFormat_data()
{
    QTest::addColumn<bool>("match");
    QTest::newRow("keep-project") << false;
    QTest::newRow("match-source") << true;
}

void EditSessionTest::offersFirstVideoFormat()
{
    QFETCH(bool, match);
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const QJsonObject format{{"width", 1280}, {"height", 720}, {"fpsNum", 30000}, {"fpsDen", 1001}};
    auto fixture = mediaManifest();
    auto assets = fixture["assets"].toArray();
    auto asset = assets.at(0).toObject();
    auto streams = asset["streams"].toArray();
    auto stream = streams.at(0).toObject();
    stream["canvas"] = format;
    streams.replace(0, stream);
    asset["streams"] = streams;
    assets.replace(0, asset);
    fixture["assets"] = assets;
    QVERIFY(!writeManifest(directory, QJsonDocument(fixture).toJson()).isEmpty());

    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.property("canvasOffer").toMap().isEmpty());
    const auto initial = store.currentProject().value("canvas");
    QVERIFY(store.insertAsset(assetId, 0));
    QCOMPARE(store.property("canvasOffer").toMap(), format.toVariantMap());
    bool answered = false;
    QVERIFY(QMetaObject::invokeMethod(&store, "answerCanvasOffer", Q_RETURN_ARG(bool, answered), Q_ARG(bool, match)));
    QVERIFY(answered);
    QCOMPARE(store.currentProject().value("canvas").toMap(), match ? format.toVariantMap() : initial.toMap());
    QVERIFY(store.property("canvasOffer").toMap().isEmpty());

    ProjectStore reopened(directory.path());
    QVERIFY(reopened.openProject(fixtureId));
    QCOMPARE(reopened.currentProject().value("canvas"), store.currentProject().value("canvas"));
    QVERIFY(reopened.property("canvasOffer").toMap().isEmpty());

    QVERIFY(reopened.currentProject().value("canvasOfferAnswered").toBool());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("canvas"), initial);
    QCOMPARE(store.canvasOffer(), format.toVariantMap());
    QVERIFY(store.redo());
    QVERIFY(store.property("canvasOffer").toMap().isEmpty());
}
