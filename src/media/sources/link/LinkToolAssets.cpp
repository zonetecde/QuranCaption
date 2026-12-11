#include "LinkToolAssets.h"

#include <QHash>

namespace {
/** Release asset hashes published by yt-dlp, ffmpeg-static and QuickJS-NG. */
const QHash<QString, QByteArray> checksums = {
    {"ffmpeg-darwin-arm64", "a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584"},
    {"ffmpeg-darwin-x64", "ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894"},
    {"ffmpeg-linux-arm64", "6bb182d0d75d23028db82e9e4f723ca69b853d055698486e6984ddb2c06fb8ce"},
    {"ffmpeg-linux-x64", "e7e7fb30477f717e6f55f9180a70386c62677ef8a4d4d1a5d948f4098aa3eb99"},
    {"ffmpeg-win32-x64", "04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00"},
    {"ffprobe-darwin-arm64", "bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64"},
    {"ffprobe-darwin-x64", "fa3add0ce901f7241abe0dfc0155d958fc834aca3f8ce61f87cc712ae669c1e0"},
    {"ffprobe-linux-arm64", "d17ae9b4c297d48e2521ba14e417bb0537c6ff77c584cdbcd6bb0d8d0307a2e8"},
    {"ffprobe-linux-x64", "4f231a1960d83e403d08f7971e271707bec278a9ae18e21b8b5b03186668450d"},
    {"ffprobe-win32-x64", "3a7e2dc003dc2cd1472827e4c7c4f056ae1ae0ae7c5bbc580c99b49827351ba4"},
    {"qjs-darwin-arm64", "91fe89916d3b0a6c01c4dc8382a99c3c1fd91ecfc214aa81ca051902bcce590d"},
    {"qjs-darwin-x86_64", "fa2c5dc78095daff566b32fab995ced12927875253b84216b91b834af2ef2b74"},
    {"qjs-linux-aarch64", "2c005c7171424a598d31c53c8dc4a0ae2e4958eb6fbb37908c885a307c78187c"},
    {"qjs-linux-x86_64", "85ded23b9fabe8c1644fc40a8d2bbdd71157affcbd807359c618cc717ee24d7d"},
    {"qjs-windows-x86_64.exe", "ff03398d74ea6e6bd3a8e58058f7003225abcac229d7d57775b7aaae812a49c7"},
    {"yt-dlp.exe", "ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5"},
    {"yt-dlp_arm64.exe", "c573b573e0a12d6889ab9c39a96377026cfb31b50503499f9793cca69c0f6c82"},
    {"yt-dlp_linux", "babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046"},
    {"yt-dlp_linux_aarch64", "08f4e51c5b8ed97db1a9ee4b0a30d4865472223f8ebb8684dc343f726e2cac31"},
    {"yt-dlp_macos", "4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417"},
    {"yt-dlp_musllinux", "de21a46c4d117fcf3f5385772a25e906923718a0d9540a5826abb8c77eeead80"},
    {"yt-dlp_musllinux_aarch64", "cec99908fc61561d909a8b36fba78c089eb95594ffb23d58778378526e76ff47"}
};

struct Platform {
    const char *os, *cpu, *downloader, *ffmpegTarget, *quickJs;
};
const Platform platforms[] = {
    {"windows", "x86_64", "yt-dlp.exe", "win32-x64", "qjs-windows-x86_64.exe"},
    {"windows", "arm64", "yt-dlp_arm64.exe", "win32-x64", "qjs-windows-x86_64.exe"},
    {"macos", "x86_64", "yt-dlp_macos", "darwin-x64", "qjs-darwin-x86_64"},
    {"macos", "arm64", "yt-dlp_macos", "darwin-arm64", "qjs-darwin-arm64"},
    {"linux", "x86_64", "yt-dlp_linux", "linux-x64", "qjs-linux-x86_64"},
    {"linux", "arm64", "yt-dlp_linux_aarch64", "linux-arm64", "qjs-linux-aarch64"},
    {"linux-musl", "x86_64", "yt-dlp_musllinux", "linux-x64", "qjs-linux-x86_64"},
    {"linux-musl", "arm64", "yt-dlp_musllinux_aarch64", "linux-arm64", "qjs-linux-aarch64"}
};
}

QString LinkToolAssets::hostPlatform()
{
#if defined(Q_OS_WIN)
    return "windows";
#elif defined(Q_OS_MACOS)
    return "macos";
#elif defined(Q_OS_LINUX) && !defined(Q_OS_ANDROID)
#ifdef __GLIBC__
    return "linux";
#else
    return "linux-musl";
#endif
#else
    return {};
#endif
}

LinkToolAssets::Asset LinkToolAssets::release(const QString &tool, const QString &os, const QString &cpu)
{
    for (const auto &platform : platforms) {
        if (os != platform.os || cpu != platform.cpu) continue;
        QString release, file;
        if (tool == "yt-dlp") {
            release = "yt-dlp/yt-dlp/releases/download/2026.12.06/";
            file = platform.downloader;
        } else if (tool == "ffmpeg" || tool == "ffprobe") {
            release = "eugeneware/ffmpeg-static/releases/download/b6.1.1/";
            file = tool + '-' + platform.ffmpegTarget;
        } else if (tool == "qjs") {
            release = "quickjs-ng/quickjs/releases/download/v0.18.0/";
            file = platform.quickJs;
        } else return {};
        return {QUrl("https://github.com/" + release + file), checksums.value(file)};
    }
    return {};
}
