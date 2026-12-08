#include "export/audio/Mp4AudioMix.h"

#include <QByteArray>
#include <QtTest>

namespace {

/** Creates stereo PCM with the same shape as the Qt audio decoder output. */
QAudioBuffer audio(qint64 timestampUs, int frames, float value)
{
    QVector<float> pcm(frames * Mp4AudioMix::format().channelCount(), value);
    return {QByteArray(reinterpret_cast<const char *>(pcm.constData()), pcm.size() * sizeof(float)),
            Mp4AudioMix::format(), timestampUs};
}

/** Checks the duration and samples in a block from the mixer. */
void expectBlock(const QAudioBuffer &block, int frames, float value)
{
    QCOMPARE(block.frameCount(), frames);
    const auto *pcm = block.constData<float>();
    for (int i = 0; i < frames * block.format().channelCount(); ++i)
        QCOMPARE(pcm[i], value);
}

}

class Mp4AudioMixTest : public QObject
{
    Q_OBJECT

private slots:
    /** Preserves the leading and internal gaps of a delayed AAC stream. */
    void preservesAudioTimestampGaps()
    {
        Mp4AudioMix mix;
        mix.begin(0, 1000000, {0});
        QString error;
        QVERIFY2(mix.append(0, audio(216292, 1024, 0.25f), error), qPrintable(error));
        QVERIFY2(mix.append(0, audio(264917, 1024, 0.5f), error), qPrintable(error));
        expectBlock(mix.take(20000), 10382, 0.0f);
        expectBlock(mix.take(20000), 1024, 0.25f);
        expectBlock(mix.take(20000), 1310, 0.0f);
        const auto block = mix.take(20000);
        QCOMPARE(block.startTime(), 264917);
        expectBlock(block, 1024, 0.5f);
    }

    /** Holds a long silent interval without charging its samples against the PCM queue. */
    void handlesLongGapsWithBoundedMemory()
    {
        Mp4AudioMix mix;
        mix.begin(0, 12010000, {0});
        QString error;
        QVERIFY2(mix.append(0, audio(12000000, 480, 0.25f), error), qPrintable(error));
        for (int second = 0; second < 12; ++second)
            expectBlock(mix.take(48000), 48000, 0.0f);
        expectBlock(mix.take(48000), 480, 0.25f);
        QVERIFY(mix.complete());
    }
};

QTEST_GUILESS_MAIN(Mp4AudioMixTest)
#include "mp4audiomix_test.moc"
