#include "VisualProviderTest.h"
#include "app/UserSettings.h"
#include "media/sources/visual/VisualLibrary.h"
#include <QJsonArray>
#include <QJsonDocument>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <QTest>

void VisualProviderTest::cachedBatches()
{
    QStandardPaths::setTestModeEnabled(true);
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    UserSettings settings(directory.filePath("preferences.json"));
    const VisualQuery query{"pinterest", "cached landscape fixture", {{"orientation", "landscape"}, {"type", "video"}}};
    {
        QNetworkDiskCache cache;
        cache.setCacheDirectory(QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + "/visual-pages");
        const QStringList cursors{{}, "second", "third", "fourth"};
        // A sparse page, an entirely filtered page, an oversized page and a short final page.
        const QList<int> matches{3, 0, 21, 2};
        int nextId = 0;
        for (int page = 0; page < cursors.size(); ++page) {
            QJsonArray rows;
            for (int row = 0; row < 24; ++row)
                rows.append(QJsonObject{{"name", QString::number(nextId++)}, {"width", row < matches[page] ? 1920 : 720},
                                        {"height", 1080}});
            const auto meta = visualCacheEntry(query, "video", cursors[page]);
            auto *out = cache.prepare(meta);
            QVERIFY(out);
            out->write(QJsonDocument(QJsonObject{{"items", rows}, {"next", cursors.value(page + 1)}}).toJson());
            cache.insert(out);
            QVERIFY2(cache.metaData(meta.url()).isValid(), qPrintable(cache.cacheDirectory()));
        }
    }
    for (int session = 0; session < 2; ++session) {
        VisualLibrary library(&settings);
        library.search(query.provider, query.text, query.filters);
        for (int expected : {10, 20, 26}) {
            if (expected > 10)
                library.loadMore();
            QTRY_VERIFY(!library.busy());
            QCOMPARE(library.status(), QString{});
            QCOMPARE(library.rowCount(), expected);
            QCOMPARE(library.more(), expected < 26);
        }
        QSet<QString> names;
        for (const auto &row : library.items())
            names.insert(row.toMap().value("name").toString());
        QCOMPARE(names.size(), 26);
        library.loadMore();
        QCOMPARE(library.rowCount(), 26);
    }
}
