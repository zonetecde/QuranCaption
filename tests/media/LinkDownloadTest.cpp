#include "media/sources/link/LinkArguments.h"
#include "media/sources/link/LinkDownloader.h"
#include "media/sources/link/LinkToolAssets.h"

#include <QTest>
#include <QSignalSpy>

class LinkDownloadTest : public QObject
{
    Q_OBJECT
private slots:
    /** Exercises each CPU and operating system without using the build host as a proxy. */
    void platformAssets()
    {
        const QList<QStringList> cases = {
            {"windows", "x86_64", "yt-dlp.exe", "ffmpeg-win32-x64", "qjs-windows-x86_64.exe"},
            {"windows", "arm64", "yt-dlp_arm64.exe", "ffmpeg-win32-x64", "qjs-windows-x86_64.exe"},
            {"macos", "x86_64", "yt-dlp_macos", "ffmpeg-darwin-x64", "qjs-darwin-x86_64"},
            {"macos", "arm64", "yt-dlp_macos", "ffmpeg-darwin-arm64", "qjs-darwin-arm64"},
            {"linux", "x86_64", "yt-dlp_linux", "ffmpeg-linux-x64", "qjs-linux-x86_64"},
            {"linux", "arm64", "yt-dlp_linux_aarch64", "ffmpeg-linux-arm64", "qjs-linux-aarch64"}
        };
        for (const auto &row : cases) {
            for (const auto &tool : {QString("yt-dlp"), QString("ffmpeg"), QString("ffprobe"), QString("qjs")}) {
                const auto asset = LinkToolAssets::release(tool, row[0], row[1]);
                const QString name = tool == "yt-dlp" ? row[2] : tool == "qjs" ? row[4]
                                            : QString(row[3]).replace("ffmpeg", tool);
                const auto repo = tool == "yt-dlp" ? "yt-dlp/yt-dlp" : tool == "qjs" ? "quickjs-ng/quickjs"
                                                                                      : "eugeneware/ffmpeg-static";
                QCOMPARE(asset.url.host(), "github.com");
                QCOMPARE(asset.url.scheme(), "https");
                QVERIFY(asset.url.path().startsWith('/' + QString(repo) + "/releases/download/"));
                QCOMPARE(asset.url.fileName(), name);
                QCOMPARE(QByteArray::fromHex(asset.sha256).size(), 32);
            }
        }
        for (const auto &os : {"android", "ios", "freebsd"})
            QVERIFY(LinkToolAssets::release("yt-dlp", os, "arm64").url.isEmpty());
        QVERIFY(LinkToolAssets::release("yt-dlp", "linux", "mips").url.isEmpty());
    }

    /** Verifies single-media output, decimal timestamps, quality ceilings and exact video cuts. */
    void arguments()
    {
        const QString url = "https://example.test/clip?v=x&list=y";
        QVariantMap options{{"mode", "video"}, {"quality", 720}, {"start", "1:02.5"}, {"end", "120"}, {"precise", true}};
        QString error;
        auto arguments = LinkArguments::build(url, options, &error);
        QVERIFY2(error.isEmpty(), qPrintable(error));
        QVERIFY(arguments.contains("*62.5-120"));
        QVERIFY(arguments.contains("--force-keyframes-at-cuts"));
        QVERIFY(arguments.contains("bv*[height<=720]+ba/b[height<=720]"));
        QVERIFY(arguments.contains("--no-playlist"));
        QCOMPARE(arguments.last(), url);
        options["mode"] = "audio";
        options["quality"] = 192;
        options["end"] = "";
        arguments = LinkArguments::build(url, options, &error);
        QVERIFY(arguments.contains("*62.5-inf"));
        QVERIFY(arguments.contains("mp3"));
        QVERIFY(arguments.contains("192K"));
        QVERIFY(!arguments.contains("--force-keyframes-at-cuts"));
        options["mode"] = "video_no_audio";
        options["quality"] = 0;
        arguments = LinkArguments::build(url, options, &error);
        QVERIFY(arguments.join(' ').contains("bv[height<=1080]"));
    }

    /** A canceled request cannot publish its file to a later project. */
    void cancelsProjectRequest()
    {
        LinkDownloader downloader;
        QSignalSpy ready(&downloader, &LinkDownloader::ready);
        downloader.start("first", "https://example.test/clip", {{"mode","audio"}});
        QVERIFY(downloader.busy());
        downloader.start("second", "https://example.test/clip", {{"mode","video"}});
        QCOMPARE(downloader.property("projectId").toString(), "first");
        downloader.cancel();
        QTRY_VERIFY_WITH_TIMEOUT(!downloader.busy(), 20000);
        QCOMPARE(ready.count(), 0);
        downloader.start("second", "file:///local", {{"mode","audio"}});
        QVERIFY(!downloader.busy());
        QCOMPARE(downloader.property("projectId").toString(), "second");
        QVERIFY(!downloader.property("error").toString().isEmpty());
    }

    /** Rejects local and malformed sources and invalid ranges before acquiring any tools. */
    void invalidRequests()
    {
        QString error;
        for (const auto &url : {"file:///test.mp4", "--config=test", "https://", "ftp://example.test/clip"})
            QVERIFY(LinkArguments::build(url, {{"mode","audio"}}, &error).isEmpty());
        for (const auto &time : {"1:99", "-1", "3:3:3:3", "nan", "7.0.5"})
            QVERIFY(LinkArguments::build("https://example.test", {{"mode","audio"},{"start",time}}, &error).isEmpty());
        for (const auto &options : QList<QVariantMap>{{{"mode","audio"},{"start",20},{"end",10}},
                                                       {{"mode","video"},{"quality",123}}, {{"mode","typo"}}})
            QVERIFY(LinkArguments::build("https://example.test", options, &error).isEmpty());
    }
};

QTEST_GUILESS_MAIN(LinkDownloadTest)
#include "LinkDownloadTest.moc"
