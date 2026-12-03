package org.qurancaption.exportbench;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaCodec;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.function.IntConsumer;

final class BenchmarkExport {
    static final String DIRECTORY = Environment.DIRECTORY_DOWNLOADS + "/QuranCaption";

    static final class Result {
        final Uri uri;
        final String fileName;
        final String codec;
        final long elapsedMs;

        /** Records the published MP4 and the elapsed export time. */
        Result(Uri uri, String fileName, String codec, long elapsedMs) {
            this.uri = uri;
            this.fileName = fileName;
            this.codec = codec;
            this.elapsedMs = elapsedMs;
        }
    }

    /** Exports the whole repeated timeline and returns the verified MP4 location. */
    static Result run(Context context, int minutes, IntConsumer progress) throws Exception {
        File directory = new File(context.getCacheDir(), "fixture-1");
        if (!directory.mkdir() && !directory.isDirectory()) {
            throw new IOException("Impossible de préparer les médias du test.");
        }
        File base = stageAsset(context, directory, "base.mp4");
        File overlay = stageAsset(context, directory, "overlay.mp4");
        File recitation = stageAsset(context, directory, "recitation.wav");
        File ambience = stageAsset(context, directory, "ambience.wav");
        Bitmap[] captions = new Bitmap[6];
        File audio = File.createTempFile("audio-", ".mp4", context.getCacheDir());
        try {
            loadCaptions(context, captions);
            long start = SystemClock.elapsedRealtime();
            progress.accept(0);
            AudioMix.encode(recitation, ambience, audio, minutes);
            return render(context, base, overlay, captions, audio, minutes, start, progress);
        } finally {
            audio.delete();
            for (Bitmap caption : captions) {
                if (caption != null) {
                    caption.recycle();
                }
            }
        }
    }

    /** Copies compressed APK media once, with a temporary file for interrupted copies. */
    private static File stageAsset(Context context, File directory, String name) throws IOException {
        File target = new File(directory, name);
        if (target.isFile()) {
            return target;
        }
        File download = File.createTempFile("asset-", ".part", directory);
        try {
            try (InputStream source = context.getAssets().open(name);
                 FileOutputStream output = new FileOutputStream(download)) {
                byte[] buffer = new byte[128 * 1024];
                int count;
                while ((count = source.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                }
            }
            if (!download.renameTo(target)) {
                throw new IOException("Impossible de préparer " + name);
            }
            return target;
        } finally {
            download.delete();
        }
    }

    /** Loads the fixed, premultiplied RGBA subtitle textures from the APK. */
    private static void loadCaptions(Context context, Bitmap[] captions) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inScaled = false;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        for (int index = 0; index < captions.length; index++) {
            try (InputStream source = context.getAssets().open("sub" + index + ".png")) {
                captions[index] = BitmapFactory.decodeStream(source, null, options);
                if (captions[index] == null || captions[index].getWidth() != 1000
                        || captions[index].getHeight() != 240) {
                    throw new IOException("Texture de sous-titres incorrecte : " + index);
                }
            }
        }
    }

    /** Streams encoded video and AAC into Downloads, then verifies and publishes the file. */
    private static Result render(Context context, File base, File overlay, Bitmap[] captions,
                                 File audio, int minutes, long start, IntConsumer progress)
            throws Exception {
        ContentResolver resolver = context.getContentResolver();
        String timestamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(new Date());
        String name = "QC-V4-export-" + minutes + "min-" + timestamp + ".mp4";
        ContentValues metadata = new ContentValues();
        metadata.put(MediaStore.Downloads.DISPLAY_NAME, name);
        metadata.put(MediaStore.Downloads.MIME_TYPE, "video/mp4");
        metadata.put(MediaStore.Downloads.RELATIVE_PATH, DIRECTORY);
        metadata.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, metadata);
        if (uri == null) {
            throw new IOException("Impossible de créer un fichier dans Téléchargements.");
        }

        String codec;
        long elapsedMs;
        boolean published = false;
        try {
            long durationUs = minutes * 60_000_000L;
            try (ParcelFileDescriptor output = resolver.openFileDescriptor(uri, "rw")) {
                if (output == null) {
                    throw new IOException("Impossible d’ouvrir le fichier MP4.");
                }
                try (MuxedOutput sink = new MuxedOutput(output, audio, durationUs, progress)) {
                    codec = VideoRenderer.export(base, overlay, captions, minutes, sink);
                    sink.finish();
                }
            }
            elapsedMs = SystemClock.elapsedRealtime() - start;
            inspect(context, uri, durationUs);
            metadata.clear();
            metadata.put(MediaStore.Downloads.IS_PENDING, 0);
            if (resolver.update(uri, metadata, null, null) != 1) {
                throw new IOException("Impossible de publier le MP4 dans Téléchargements.");
            }
            published = true;
        } finally {
            if (!published) {
                resolver.delete(uri, null, null);
            }
        }
        return new Result(uri, name, codec, elapsedMs);
    }

    /** Checks the completed container has the expected two streams and duration. */
    private static void inspect(Context context, Uri uri, long expectedUs) throws IOException {
        MediaExtractor probe = new MediaExtractor();
        try {
            probe.setDataSource(context, uri, null);
            boolean video = false;
            boolean audio = false;
            for (int track = 0; track < probe.getTrackCount(); track++) {
                MediaFormat format = probe.getTrackFormat(track);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (MediaFormat.MIMETYPE_VIDEO_AVC.equals(mime)) {
                    int width = format.getInteger(MediaFormat.KEY_WIDTH);
                    int height = format.getInteger(MediaFormat.KEY_HEIGHT);
                    video = format.getInteger("crop-right", width - 1)
                            - format.getInteger("crop-left", 0) + 1 == 1080
                            && format.getInteger("crop-bottom", height - 1)
                            - format.getInteger("crop-top", 0) + 1 == 1920;
                }
                if (MediaFormat.MIMETYPE_AUDIO_AAC.equals(mime)) {
                    audio = format.getInteger(MediaFormat.KEY_SAMPLE_RATE) == AudioMix.SAMPLE_RATE
                            && format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) == 2;
                }
                if (Math.abs(format.getLong(MediaFormat.KEY_DURATION) - expectedUs) > 50_000) {
                    throw new IOException("La durée du MP4 est incorrecte.");
                }
            }
            if (!video || !audio || probe.getTrackCount() != 2) {
                throw new IOException("Le MP4 ne contient pas les deux pistes attendues.");
            }
        } finally {
            probe.release();
        }
    }

    private static final class MuxedOutput implements VideoRenderer.Sink, AutoCloseable {
        private final MediaExtractor audio = new MediaExtractor();
        private final MediaMuxer muxer;
        private final long durationUs;
        private final IntConsumer progress;
        private final ByteBuffer packet = ByteBuffer.allocateDirect(8192);
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private int videoTrack;
        private final int audioTrack;

        /** Opens the target muxer and reads the actual AAC configuration from the temp MP4. */
        MuxedOutput(ParcelFileDescriptor output, File source, long durationUs, IntConsumer progress)
                throws IOException {
            this.durationUs = durationUs;
            this.progress = progress;
            MediaMuxer target = null;
            try {
                audio.setDataSource(source.getAbsolutePath());
                audio.selectTrack(0);
                target = new MediaMuxer(output.getFileDescriptor(),
                        MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                audioTrack = target.addTrack(audio.getTrackFormat(0));
                muxer = target;
            } catch (IOException | RuntimeException error) {
                audio.release();
                if (target != null) {
                    target.release();
                }
                throw error;
            }
        }

        /** Registers the video encoder configuration and starts both tracks. */
        @Override public void format(MediaFormat format) {
            videoTrack = muxer.addTrack(format);
            muxer.start();
        }

        /** Writes audio up to this frame's timestamp and then the encoded video sample. */
        @Override public void sample(ByteBuffer video, MediaCodec.BufferInfo videoInfo) {
            writeAudioThrough(videoInfo.presentationTimeUs);
            info.set(videoInfo.offset, videoInfo.size, videoInfo.presentationTimeUs,
                    videoInfo.flags & ~MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            muxer.writeSampleData(videoTrack, video, info);
        }

        /** Forwards completed frame counts to the benchmark UI. */
        @Override public void progress(int framesDone) {
            progress.accept(framesDone);
        }

        /** Completes the final AAC packet and sets both track endpoints. */
        void finish() {
            writeAudioThrough(durationUs);
            packet.clear();
            info.set(0, 0, durationUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            muxer.writeSampleData(audioTrack, packet, info);
            muxer.writeSampleData(videoTrack, packet, info);
            muxer.stop();
        }

        /** Copies remaining AAC samples up to the given timeline timestamp. */
        private void writeAudioThrough(long positionUs) {
            long time = audio.getSampleTime();
            while (time >= 0 && time <= positionUs && time < durationUs) {
                packet.clear();
                int length = audio.readSampleData(packet, 0);
                info.set(0, length, time, MediaCodec.BUFFER_FLAG_KEY_FRAME);
                muxer.writeSampleData(audioTrack, packet, info);
                audio.advance();
                time = audio.getSampleTime();
            }
        }

        /** Releases the staging reader and final muxer, including on an export failure. */
        @Override public void close() {
            try {
                muxer.release();
            } finally {
                audio.release();
            }
        }
    }
}
