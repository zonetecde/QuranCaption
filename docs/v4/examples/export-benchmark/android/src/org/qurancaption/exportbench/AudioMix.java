package org.qurancaption.exportbench;

import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.os.SystemClock;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;

final class AudioMix {
    static final int SAMPLE_RATE = 48_000;
    private static final int SAMPLES_PER_MINUTE = 60 * SAMPLE_RATE;
    private static final String AAC = MediaFormat.MIMETYPE_AUDIO_AAC;

    /** Mixes and encodes all requested PCM frames into a temporary AAC track. */
    static void encode(File recitation, File ambience, File output, int minutes) throws IOException {
        ShortBuffer voice = readPcm(recitation);
        ShortBuffer background = readPcm(ambience);
        MediaFormat format = MediaFormat.createAudioFormat(AAC, SAMPLE_RATE, 2);
        format.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        format.setInteger(MediaFormat.KEY_BIT_RATE, 192_000);

        MediaCodec codec = MediaCodec.createEncoderByType(AAC);
        try {
            codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            MediaMuxer muxer = new MediaMuxer(output.getAbsolutePath(),
                    MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            try {
                pump(codec, muxer, voice, background, minutes * SAMPLES_PER_MINUTE);
                muxer.stop();
            } finally {
                muxer.release();
            }
        } finally {
            codec.release();
        }
    }

    /** Loads the one-minute PCM fixture and skips WAV metadata chunks. */
    private static ShortBuffer readPcm(File file) throws IOException {
        int dataBytes = SAMPLES_PER_MINUTE * Short.BYTES;
        byte[] bytes;
        try (RandomAccessFile input = new RandomAccessFile(file, "r")) {
            if (input.length() < dataBytes + 44 || input.length() > dataBytes + 65_536) {
                throw new IOException("Durée de source audio incorrecte : " + file.getName());
            }
            bytes = new byte[(int) input.length()];
            input.readFully(bytes);
        }
        ByteBuffer wave = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (wave.getInt(0) != 0x46464952 || wave.getInt(8) != 0x45564157
                || wave.getInt(12) != 0x20746d66 || wave.getInt(16) != 16
                || wave.getShort(20) != 1 || wave.getShort(22) != 1
                || wave.getInt(24) != SAMPLE_RATE || wave.getShort(34) != 16) {
            throw new IOException("Format de source WAV incorrect : " + file.getName());
        }
        wave.position(36);
        while (wave.remaining() >= 8) {
            int kind = wave.getInt();
            int length = wave.getInt();
            if (length < 0 || length + (long) (length & 1) > wave.remaining()) {
                break;
            }
            if (kind == 0x61746164 && length == dataBytes) {
                wave.limit(wave.position() + length);
                return wave.asShortBuffer();
            }
            wave.position(wave.position() + length + (length & 1));
        }
        throw new IOException("Données PCM manquantes : " + file.getName());
    }

    /** Feeds the repeated mix to the AAC encoder and drains all output through EOS. */
    private static void pump(MediaCodec codec, MediaMuxer muxer, ShortBuffer voice,
                             ShortBuffer background, int totalFrames) throws IOException {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        int inputFrame = 0;
        int track = -1;
        boolean inputEnded = false;
        long lastProgress = SystemClock.elapsedRealtime();
        long firstTimestampUs = Long.MIN_VALUE;
        while (SystemClock.elapsedRealtime() - lastProgress < 20_000) {
            if (!inputEnded) {
                int input = codec.dequeueInputBuffer(1_000);
                if (input >= 0) {
                    int count = pushInput(codec, input, voice, background, inputFrame, totalFrames);
                    inputFrame += count;
                    inputEnded = count == 0;
                    lastProgress = SystemClock.elapsedRealtime();
                }
            }

            int output = codec.dequeueOutputBuffer(info, 1_000);
            if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                track = muxer.addTrack(codec.getOutputFormat());
                muxer.start();
                lastProgress = SystemClock.elapsedRealtime();
            }
            if (output < 0) {
                continue;
            }
            lastProgress = SystemClock.elapsedRealtime();
            boolean ended = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            try {
                if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                    if (firstTimestampUs == Long.MIN_VALUE) {
                        firstTimestampUs = info.presentationTimeUs;
                    }
                    info.presentationTimeUs -= firstTimestampUs;
                    info.flags &= ~MediaCodec.BUFFER_FLAG_END_OF_STREAM;
                    muxer.writeSampleData(track, codec.getOutputBuffer(output), info);
                }
            } finally {
                codec.releaseOutputBuffer(output, false);
            }
            if (ended) {
                return;
            }
        }
        throw new IOException("L’encodeur AAC ne répond plus.");
    }

    /** Writes one encoder input buffer and returns its number of stereo frames. */
    private static int pushInput(MediaCodec codec, int input, ShortBuffer voice,
                                 ShortBuffer background, int from, int totalFrames) {
        ByteBuffer target = codec.getInputBuffer(input);
        target.clear();
        ShortBuffer pcm = target.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
        int count = Math.min(pcm.remaining() / 2, totalFrames - from);
        int sample = from % SAMPLES_PER_MINUTE;
        for (int frame = 0; frame < count; frame++) {
            int mixed = Math.round(0.8f * voice.get(sample) + 0.25f * background.get(sample));
            short value = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, mixed));
            pcm.put(value);
            pcm.put(value);
            if (++sample == SAMPLES_PER_MINUTE) {
                sample = 0;
            }
        }
        int flags = count == 0 ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0;
        codec.queueInputBuffer(input, 0, count * 2 * Short.BYTES,
                from * 1_000_000L / SAMPLE_RATE, flags);
        return count;
    }
}
