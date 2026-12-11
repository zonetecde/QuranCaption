#include "media/sources/visual/VisualProvider.h"
#include "media/sources/visual/HlsPlaylist.h"
#include "media/sources/visual/HlsMux.h"
#include <QMediaMetaData>
#include <QMediaPlayer>
#include <QTemporaryDir>
#include <QTest>
#include <QUrlQuery>

#include "VisualProviderTest.h"

/** Uses dimensions of the actual downloadable MP4 for resolution and orientation. */
void VisualProviderTest::pexelsRendition()
{
    const auto json = R"({"videos":[{"id":7,"width":3840,"height":2160,"url":"https://www.pexels.com/video/7/",
      "video_files":[{"file_type":"video/mp4","link":"https://player.vimeo.com/external/a.mp4","width":360,"height":640},
                     {"file_type":"video/mp4","link":"https://videos.pexels.com/b.mp4","width":1080,"height":1920}]}]})";
    const VisualQuery query{"pexels", "water", {{"orientation","portrait"},{"resolution",1080}}};
    const auto page = visualPage(query, "video", "1", json);
    QVERIFY(page.valid);
    QCOMPARE(page.items.size(), 1);
    const auto item = page.items.first().toMap();
    QCOMPARE(item.value("previewVideo").toString(), "https://player.vimeo.com/external/a.mp4");
    QCOMPARE(item.value("url").toString(), "https://videos.pexels.com/b.mp4");
    QCOMPARE(item.value("width").toInt(), 1080);
    QVERIFY(visualMatches(item, query.filters));
    QVERIFY(!visualMatches(item, {{"orientation","landscape"}}));
    QVERIFY(!visualMatches(item, {{"resolution",2160}}));
    QVERIFY(!visualMatches(item, {{"duration","short"}}));
    QCOMPARE(visualRequest(query, "video", "1", "secret").url().path(), "/v1/videos/search");
}

/** Keeps Pinterest bookmarks opaque and rejects the poster image of a story video. */
void VisualProviderTest::pinterestStory()
{
    const auto json = R"({"resource_response":{"bookmark":"opaque+/=","data":{"results":[
     {"id":"p_1","images":{"orig":{"url":"https://i.pinimg.com/a.jpg","width":640,"height":480}},
      "story_pin_data":{"pages":[{"blocks":[{"video":{"video_list":{
        "hls":{"url":"https://v1.pinimg.com/a.m3u8","width":1080,"height":1920,"duration":15000}}}}]}]}}]}}})";
    const VisualQuery query{"pinterest", {}, {}};
    const auto page = visualPage(query, "video", "", json);
    QCOMPARE(page.next, "opaque+/=");
    QCOMPARE(page.items.size(), 1);
    const auto item = page.items.first().toMap();
    QVERIFY(item.value("hls").toBool());
    QVERIFY(visualMatches(item, {{"duration","medium"}}));
    QVERIFY(!visualMatches(item, {{"duration","short"}}));
    QVERIFY(visualPage(query, "photo", "", json).items.isEmpty());
    QVERIFY(visualPage(query, "video", page.next, json).next.isEmpty());
}

/** Applies filters to the dimensions of the available scaled Pixabay image. */
void VisualProviderTest::pixabayScaledPhoto()
{
    const auto json = R"({"totalHits":48,"hits":[{"id":2,"imageWidth":4000,"imageHeight":2000,
        "largeImageURL":"https://pixabay.com/get/a.jpg","pageURL":"https://pixabay.com/photos/a-2/"}]})";
    const VisualQuery query{"pixabay", "ice", {{"orientation","landscape"}}};
    const auto page = visualPage(query, "photo", "1", json);
    QCOMPARE(page.next, "2");
    QCOMPARE(page.items.size(), 1);
    const auto item = page.items.first().toMap();
    QCOMPARE(item.value("height").toInt(), 640);
    QVERIFY(!visualMatches(item, {{"resolution",720}}));
    QCOMPARE(QUrlQuery(visualRequest(query, "photo", "1", "private").url()).queryItemValue("orientation"), "horizontal");
    QVERIFY(!visualPage(query, "photo", "2", "<html>error</html>").valid);
}
void VisualProviderTest::hlsPlaylists()
{
    const QUrl base("https://v1.pinimg.com/videos/master.m3u8");
    const QByteArray master("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",URI=\"audio.m3u8\"\n"
        "#EXT-X-STREAM-INF:BANDWIDTH=300,RESOLUTION=1280x720,AUDIO=\"a\"\n720.m3u8\n"
        "#EXT-X-STREAM-INF:BANDWIDTH=200,RESOLUTION=1920x1080,AUDIO=\"a\"\n1080.m3u8");
    const auto selected = readHlsPlaylist(base, master);
    QCOMPARE(selected.video, base.resolved(QUrl("1080.m3u8")));
    QCOMPARE(selected.audio, base.resolved(QUrl("audio.m3u8")));
    QCOMPARE(selected.size, QSize(1920,1080));
    const QByteArray media("#EXTM3U\n#EXT-X-MAP:URI=\"file.mp4\",BYTERANGE=\"8@0\"\n"
        "#EXTINF:2\n#EXT-X-BYTERANGE:10@12\nfile.mp4\n#EXTINF:2\n#EXT-X-BYTERANGE:2\nfile.mp4\n#EXT-X-ENDLIST");
    const auto parts = readHlsPlaylist(base, media).parts;
    QCOMPARE(parts.size(), 2);
    QCOMPARE(parts.last().offset, 12);
    QCOMPARE(parts.last().length, 12);
    QVERIFY(readHlsPlaylist(base, media.chopped(14)).parts.isEmpty());
    QVERIFY(readHlsPlaylist(base, QByteArray(media).replace("file.mp4", "https://other.invalid/file.mp4")).parts.isEmpty());
    QVERIFY(readHlsPlaylist(base, QByteArray(media).replace("#EXT-X-ENDLIST", "#EXT-X-KEY:METHOD=AES-128\n#EXT-X-ENDLIST")).parts.isEmpty());
}

void VisualProviderTest::muxesPrimedAudio()
{
    const auto video = qEnvironmentVariable("QURANCAPTION_TEST_HLS_VIDEO");
    const auto audio = qEnvironmentVariable("QURANCAPTION_TEST_HLS_PRIMED_AUDIO");
    if (video.isEmpty() || audio.isEmpty())
        QSKIP("Set the HLS video fixture and an AAC fixture with a negative first presentation timestamp.");
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const auto path = directory.filePath("combined.mp4");
    const auto error = muxHlsTracks(video, audio, path, std::atomic_bool{false});
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QMediaPlayer player;
    player.setSource(QUrl::fromLocalFile(path));
    QTRY_COMPARE_WITH_TIMEOUT(player.mediaStatus(), QMediaPlayer::LoadedMedia, 12000);
    QCOMPARE(player.videoTracks().size(), 1);
    QCOMPARE(player.audioTracks().size(), 1);
    QVERIFY(player.duration() > 0);
}

QTEST_GUILESS_MAIN(VisualProviderTest)
