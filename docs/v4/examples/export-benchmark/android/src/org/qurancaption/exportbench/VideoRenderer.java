package org.qurancaption.exportbench;

import android.graphics.Bitmap;
import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLExt;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLUtils;
import android.opengl.Matrix;
import android.os.Handler;
import android.os.HandlerThread;
import android.view.Surface;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.concurrent.TimeUnit;

/** Renders the benchmark timeline directly into the AVC encoder's input surface. */
final class VideoRenderer {
    private static final String AVC = MediaFormat.MIMETYPE_VIDEO_AVC;
    private static final int WIDTH = 1080;
    private static final int HEIGHT = 1920;
    private static final int FPS = 30;
    private static final int FRAMES_PER_MINUTE = 60 * FPS;
    private static final long STALL_NS = TimeUnit.SECONDS.toNanos(15);

    interface Sink {
        /** Receives the AVC track format, including codec configuration data. */
        void format(MediaFormat format) throws Exception;

        /** Consumes an encoded sample before the codec reclaims the buffer. */
        void sample(ByteBuffer data, MediaCodec.BufferInfo info) throws Exception;

        /** Reports the number of frames submitted to the encoder. */
        void progress(int framesDone) throws Exception;
    }

    /** Encodes the requested timeline duration and returns the codec used on this device. */
    static String export(File base, File overlay, Bitmap[] captions, int minutes, Sink sink)
            throws Exception {
        if (minutes != 1 && minutes != 10) {
            throw new IllegalArgumentException("La durée doit être de 1 ou 10 minutes.");
        }
        if (captions.length != 6) {
            throw new IllegalArgumentException("Le montage contient six sous-titres.");
        }

        HandlerThread callbacks = new HandlerThread("Video frames");
        callbacks.start();
        try (Encoder encoder = Encoder.open();
             Compositor compositor = new Compositor(encoder.input, captions);
             Decoder background = new Decoder(base, new Handler(callbacks.getLooper()));
             Decoder inset = new Decoder(overlay, new Handler(callbacks.getLooper()))) {
            int frameCount = minutes * FRAMES_PER_MINUTE;
            for (int frame = 0; frame < frameCount; frame++) {
                int local = frame % FRAMES_PER_MINUTE;
                if (local == 0 && frame > 0) {
                    background.rewind();
                    inset.rewind();
                }
                encoder.drain(sink, false);
                background.advance(local);
                inset.advance(local);
                compositor.draw(background, inset, local, frame);
                if ((frame + 1) % FPS == 0) {
                    sink.progress(frame + 1);
                }
            }
            encoder.codec.signalEndOfInputStream();
            encoder.drain(sink, true);
            if (encoder.sampleCount != frameCount) {
                throw new IOException("Images AVC attendues : " + frameCount
                        + ", écrites : " + encoder.sampleCount);
            }
            return encoder.codec.getName()
                    + (encoder.codec.getCodecInfo().isHardwareAccelerated()
                    ? " (matériel)" : " (logiciel)");
        } finally {
            callbacks.quitSafely();
        }
    }

    /** Owns the surface-input encoder and streams output to the MP4 writer. */
    private static final class Encoder implements AutoCloseable {
        private final MediaCodec codec;
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private Surface input;
        private int sampleCount;

        /** Takes ownership of a selected codec instance. */
        private Encoder(MediaCodec codec) {
            this.codec = codec;
        }

        /** Tries surface-capable AVC encoders, prioritizing hardware implementations. */
        static Encoder open() throws IOException {
            MediaFormat format = MediaFormat.createVideoFormat(AVC, WIDTH, HEIGHT);
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            format.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
            format.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED);
            format.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
            format.setInteger(MediaFormat.KEY_FRAME_RATE, FPS);
            format.setInteger(MediaFormat.KEY_BIT_RATE, 8_000_000);
            format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
            format.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
            IOException error = new IOException("Aucun encodeur AVC Surface en 1080 × 1920.");
            MediaCodecInfo[] codecs =
                    new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
            for (boolean preferHardware : new boolean[]{true, false}) {
                for (MediaCodecInfo candidate : codecs) {
                    if (!candidate.isEncoder() || candidate.isAlias()
                            || candidate.isHardwareAccelerated() != preferHardware) {
                        continue;
                    }
                    try {
                        if (supportsSurface(candidate)) {
                            return start(candidate.getName(), format);
                        }
                    } catch (IOException | RuntimeException failure) {
                        error.addSuppressed(failure);
                    }
                }
            }
            throw error;
        }

        /** Checks for AVC surface input without trusting vendor size estimates. */
        private static boolean supportsSurface(MediaCodecInfo candidate) {
            for (String type : candidate.getSupportedTypes()) {
                if (AVC.equalsIgnoreCase(type)) {
                    for (int color : candidate.getCapabilitiesForType(type).colorFormats) {
                        if (color == MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface) {
                            return true;
                        }
                    }
                }
            }
            return false;
        }

        /** Configures and starts a single candidate encoder. */
        private static Encoder start(String name, MediaFormat format) throws IOException {
            Encoder encoder = new Encoder(MediaCodec.createByCodecName(name));
            try {
                encoder.codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                encoder.input = encoder.codec.createInputSurface();
                encoder.codec.start();
                return encoder;
            } catch (RuntimeException failure) {
                encoder.close();
                throw new IOException("Impossible de démarrer " + name, failure);
            }
        }

        /** Delivers available samples, waiting with a deadline during final draining. */
        void drain(Sink sink, boolean finalDrain) throws Exception {
            long deadline = System.nanoTime() + STALL_NS;
            while (true) {
                int index = codec.dequeueOutputBuffer(info, finalDrain ? 10_000 : 0);
                if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                    if (!finalDrain) {
                        return;
                    }
                    if (System.nanoTime() >= deadline) {
                        throw new IOException("L’encodeur AVC ne termine plus l’export.");
                    }
                    continue;
                }
                if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    sink.format(codec.getOutputFormat());
                }
                if (index >= 0) {
                    if (write(index, sink)) {
                        return;
                    }
                    deadline = System.nanoTime() + STALL_NS;
                }
            }
        }

        /** Sends one real sample and releases the encoder buffer even if muxing fails. */
        private boolean write(int index, Sink sink) throws Exception {
            try {
                if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                    ByteBuffer data = codec.getOutputBuffer(index);
                    data.position(info.offset);
                    data.limit(info.offset + info.size);
                    sink.sample(data, info);
                    sampleCount++;
                }
                return (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            } finally {
                codec.releaseOutputBuffer(index, false);
            }
        }

        /** Releases the encoder and the EGL window's underlying surface. */
        @Override public void close() {
            try {
                codec.release();
            } finally {
                if (input != null) {
                    input.release();
                }
            }
        }
    }

    /** Couples compressed video samples with a single latched external GPU texture. */
    private static final class Decoder implements AutoCloseable {
        private final MediaExtractor source = new MediaExtractor();
        private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        private final Object frameLock = new Object();
        private final float[] transform = new float[16];
        private MediaCodec codec;
        private SurfaceTexture texture;
        private Surface output;
        private int textureId;
        private boolean frameReady;
        private boolean sentEnd;
        private int queuedFrames;

        /** Opens a video decoder targeting an external texture in the current GL context. */
        Decoder(File file, Handler callbacks) throws IOException {
            try {
                source.setDataSource(file.getAbsolutePath());
                MediaFormat format = selectVideo();
                textureId = Compositor.makeTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES);
                texture = new SurfaceTexture(textureId);
                texture.setOnFrameAvailableListener(ignored -> signalFrame(), callbacks);
                output = new Surface(texture);
                codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
                codec.configure(format, output, null, 0);
                codec.start();
            } catch (IOException | RuntimeException failure) {
                close();
                throw failure;
            }
        }

        /** Selects the single video track in the benchmark source. */
        private MediaFormat selectVideo() throws IOException {
            for (int track = 0; track < source.getTrackCount(); track++) {
                MediaFormat format = source.getTrackFormat(track);
                if (AVC.equals(format.getString(MediaFormat.KEY_MIME))) {
                    source.selectTrack(track);
                    return format;
                }
            }
            throw new IOException("Piste vidéo H.264 introuvable.");
        }

        /** Resets both the compressed source and decoder for the next timeline repetition. */
        void rewind() {
            codec.flush();
            source.seekTo(0, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            sentEnd = false;
            queuedFrames = 0;
        }

        /** Advances exactly one decoded source frame and latches its external texture. */
        void advance(int frame) throws IOException, InterruptedException {
            long deadline = System.nanoTime() + STALL_NS;
            while (System.nanoTime() < deadline) {
                feed(frame);
                int index = codec.dequeueOutputBuffer(info, 1_000);
                if (index >= 0 && render(index, frame)) {
                    return;
                }
            }
            throw new IOException("Le décodeur ne fournit plus d’image.");
        }

        /** Feeds a bounded number of compressed frames ahead of the renderer. */
        private void feed(int frame) {
            while (!sentEnd && queuedFrames - frame < 8) {
                int index = codec.dequeueInputBuffer(0);
                if (index < 0) {
                    return;
                }
                ByteBuffer input = codec.getInputBuffer(index);
                int bytes = source.readSampleData(input, 0);
                if (bytes < 0) {
                    codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                    sentEnd = true;
                    return;
                }
                codec.queueInputBuffer(index, 0, bytes, source.getSampleTime(), 0);
                source.advance();
                queuedFrames++;
            }
        }

        /** Makes the requested frame available to OpenGL and validates its timing. */
        private boolean render(int index, int frame) throws IOException, InterruptedException {
            boolean valid = info.size > 0;
            boolean end = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            codec.releaseOutputBuffer(index, valid);
            if (!valid) {
                if (end) {
                    throw new IOException("Fin de la source avant l’image " + frame);
                }
                return false;
            }
            long expectedUs = frame * 1_000_000L / FPS;
            if (Math.abs(info.presentationTimeUs - expectedUs) > 2) {
                throw new IOException("Horodatage source inattendu à l’image " + frame
                        + " (" + info.presentationTimeUs + " µs).");
            }
            awaitFrame();
            texture.updateTexImage();
            texture.getTransformMatrix(transform);
            return true;
        }

        /** Wakes the owner thread when the decoder posts a frame to the surface. */
        private void signalFrame() {
            synchronized (frameLock) {
                frameReady = true;
                frameLock.notifyAll();
            }
        }

        /** Waits for the matching surface frame without accumulating texture buffers. */
        private void awaitFrame() throws IOException, InterruptedException {
            long deadline = System.nanoTime() + STALL_NS;
            synchronized (frameLock) {
                while (!frameReady) {
                    long remaining = deadline - System.nanoTime();
                    if (remaining <= 0) {
                        throw new IOException("Aucune image reçue sur la texture vidéo.");
                    }
                    TimeUnit.NANOSECONDS.timedWait(frameLock, remaining);
                }
                frameReady = false;
            }
        }

        /** Releases the decoder, its surface, and the external texture. */
        @Override public void close() {
            if (codec != null) {
                codec.release();
            }
            source.release();
            if (output != null) {
                output.release();
            }
            if (texture != null) {
                texture.release();
                GLES20.glDeleteTextures(1, new int[]{textureId}, 0);
            }
        }
    }

    /** Draws decoded textures and caption graphics to a single EGL window. */
    private static final class Compositor implements AutoCloseable {
        private static final int EGL_RECORDABLE_ANDROID = 0x3142;
        private static final String VARYING =
                "\n#ifdef GL_FRAGMENT_PRECISION_HIGH\n"
                + "varying highp vec2 vUv;\n#else\nvarying mediump vec2 vUv;\n#endif\n";
        private static final String VERTEX =
                "attribute vec4 aPosition; attribute vec4 aUv; uniform mat4 uMatrix;"
                + VARYING + "void main(){ gl_Position=aPosition;"
                + "vUv=(uMatrix*aUv).xy; }";
        private static final String FRAGMENT =
                "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n"
                + "#else\nprecision mediump float;\n#endif\n" + VARYING
                + "uniform SAMPLER uTexture; void main(){ gl_FragColor=texture2D(uTexture,vUv); }";

        private final FloatBuffer vertices = buffer(-1, -1, 1, -1, -1, 1, 1, 1);
        private final FloatBuffer videoUv = buffer(0, 0, 1, 0, 0, 1, 1, 1);
        private final FloatBuffer captionUv = buffer(0, 1, 1, 1, 0, 0, 1, 0);
        private final float[] identity = new float[16];
        private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
        private EGLContext context = EGL14.EGL_NO_CONTEXT;
        private EGLSurface window = EGL14.EGL_NO_SURFACE;
        private Program external;
        private Program graphic;
        private int[] captions;

        /** Creates the recordable EGL window, shader programs and caption textures. */
        Compositor(Surface target, Bitmap[] artwork) throws IOException {
            try {
                initialize(target);
                external = new Program(
                        "#extension GL_OES_EGL_image_external : require\n"
                        + FRAGMENT.replace("SAMPLER", "samplerExternalOES"));
                graphic = new Program(FRAGMENT.replace("SAMPLER", "sampler2D"));
                Matrix.setIdentityM(identity, 0);
                captions = upload(artwork);
            } catch (IOException | RuntimeException failure) {
                close();
                throw failure;
            }
        }

        /** Initializes EGL against a surface-format-compatible OpenGL ES 2 config. */
        private void initialize(Surface target) throws IOException {
            display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
            int[] version = new int[2];
            require(display != EGL14.EGL_NO_DISPLAY, "eglGetDisplay");
            require(EGL14.eglInitialize(display, version, 0, version, 1), "eglInitialize");
            int[] attributes = {
                    EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT,
                    EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                    EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8,
                    EGL14.EGL_BLUE_SIZE, 8, EGL_RECORDABLE_ANDROID, 1, EGL14.EGL_NONE
            };
            EGLConfig[] configurations = new EGLConfig[1];
            int[] count = new int[1];
            require(EGL14.eglChooseConfig(display, attributes, 0,
                    configurations, 0, 1, count, 0) && count[0] > 0, "eglChooseConfig");
            context = EGL14.eglCreateContext(display, configurations[0], EGL14.EGL_NO_CONTEXT,
                    new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
            require(context != EGL14.EGL_NO_CONTEXT, "eglCreateContext");
            window = EGL14.eglCreateWindowSurface(display, configurations[0], target,
                    new int[]{EGL14.EGL_NONE}, 0);
            require(window != EGL14.EGL_NO_SURFACE, "eglCreateWindowSurface");
            require(EGL14.eglMakeCurrent(display, window, window, context), "eglMakeCurrent");
        }

        /** Uploads the six premultiplied caption graphics once per export. */
        private static int[] upload(Bitmap[] artwork) throws IOException {
            int[] textures = new int[artwork.length];
            for (int i = 0; i < artwork.length; i++) {
                Bitmap bitmap = artwork[i];
                if (bitmap == null || bitmap.getWidth() != 1000 || bitmap.getHeight() != 240
                        || !bitmap.isPremultiplied()) {
                    throw new IOException("Image de sous-titres incorrecte : " + i);
                }
                textures[i] = makeTexture(GLES20.GL_TEXTURE_2D);
                GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bitmap, 0);
                int glError = GLES20.glGetError();
                if (glError != GLES20.GL_NO_ERROR) {
                    throw new IOException("Chargement de la texture : 0x"
                            + Integer.toHexString(glError));
                }
            }
            return textures;
        }

        /** Creates a linear, clamp-to-edge external or ordinary GL texture. */
        private static int makeTexture(int target) {
            int[] names = new int[1];
            GLES20.glGenTextures(1, names, 0);
            GLES20.glBindTexture(target, names[0]);
            GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            return names[0];
        }

        /** Composes video and caption layers and submits the surface at an explicit PTS. */
        void draw(Decoder background, Decoder inset, int local, int frame) throws IOException {
            int second = local / FPS;
            GLES20.glDisable(GLES20.GL_BLEND);
            viewport(0, 0, WIDTH, HEIGHT);
            drawVideo(background);
            if ((second >= 8 && second < 20) || (second >= 32 && second < 44)
                    || (second >= 50 && second < 58)) {
                viewport(160, 140, 640, 360);
                drawVideo(inset);
            }
            if (second % 10 >= 1 && second % 10 < 9) {
                GLES20.glEnable(GLES20.GL_BLEND);
                GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA);
                viewport(40, 1430, 1000, 240);
                drawTexture(graphic, GLES20.GL_TEXTURE_2D, captions[second / 10],
                        captionUv, identity);
            }
            require(EGLExt.eglPresentationTimeANDROID(display, window,
                    frame * 1_000_000_000L / FPS), "eglPresentationTimeANDROID");
            require(EGL14.eglSwapBuffers(display, window), "eglSwapBuffers");
        }

        /** Draws a decoder texture using its producer-supplied transform. */
        private void drawVideo(Decoder video) {
            drawTexture(external, GLES11Ext.GL_TEXTURE_EXTERNAL_OES, video.textureId,
                    videoUv, video.transform);
        }

        /** Converts the timeline's top-left rectangle to OpenGL viewport coordinates. */
        private static void viewport(int x, int y, int width, int height) {
            GLES20.glViewport(x, HEIGHT - y - height, width, height);
        }

        /** Draws a clipped textured quadrilateral into the current viewport. */
        private void drawTexture(Program program, int target, int texture, FloatBuffer uv,
                                 float[] transform) {
            GLES20.glUseProgram(program.id);
            GLES20.glUniformMatrix4fv(program.matrix, 1, false, transform, 0);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(target, texture);
            GLES20.glUniform1i(program.sampler, 0);
            GLES20.glEnableVertexAttribArray(program.position);
            GLES20.glEnableVertexAttribArray(program.uv);
            GLES20.glVertexAttribPointer(program.position, 2, GLES20.GL_FLOAT, false, 0, vertices);
            GLES20.glVertexAttribPointer(program.uv, 2, GLES20.GL_FLOAT, false, 0, uv);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        }

        /** Allocates a native-order buffer for the quad attributes. */
        private static FloatBuffer buffer(float... values) {
            FloatBuffer buffer = ByteBuffer.allocateDirect(values.length * Float.BYTES)
                    .order(ByteOrder.nativeOrder()).asFloatBuffer();
            buffer.put(values);
            buffer.position(0);
            return buffer;
        }

        /** Reports the EGL operation and driver error when the rendering surface fails. */
        private static void require(boolean success, String operation) throws IOException {
            if (!success) {
                throw new IOException(operation + " : 0x"
                        + Integer.toHexString(EGL14.eglGetError()));
            }
        }

        /** Destroys the context and all GL resources owned by it. */
        @Override public void close() {
            if (display != EGL14.EGL_NO_DISPLAY) {
                EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE,
                        EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                if (window != EGL14.EGL_NO_SURFACE) {
                    EGL14.eglDestroySurface(display, window);
                }
                if (context != EGL14.EGL_NO_CONTEXT) {
                    EGL14.eglDestroyContext(display, context);
                }
                EGL14.eglReleaseThread();
                EGL14.eglTerminate(display);
            }
        }

        /** Stores a linked program and its attribute and uniform locations. */
        private static final class Program {
            private final int id;
            private final int position;
            private final int uv;
            private final int matrix;
            private final int sampler;

            /** Links the shared vertex shader with one texture-specific fragment shader. */
            Program(String fragment) throws IOException {
                int vertexId = compile(GLES20.GL_VERTEX_SHADER, VERTEX);
                int fragmentId = compile(GLES20.GL_FRAGMENT_SHADER, fragment);
                id = GLES20.glCreateProgram();
                GLES20.glAttachShader(id, vertexId);
                GLES20.glAttachShader(id, fragmentId);
                GLES20.glLinkProgram(id);
                GLES20.glDeleteShader(vertexId);
                GLES20.glDeleteShader(fragmentId);
                int[] success = new int[1];
                GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, success, 0);
                if (success[0] == 0) {
                    throw new IOException("Liaison GLSL : " + GLES20.glGetProgramInfoLog(id));
                }
                position = GLES20.glGetAttribLocation(id, "aPosition");
                uv = GLES20.glGetAttribLocation(id, "aUv");
                matrix = GLES20.glGetUniformLocation(id, "uMatrix");
                sampler = GLES20.glGetUniformLocation(id, "uTexture");
            }

            /** Compiles one shader and surfaces driver compilation errors. */
            private static int compile(int type, String source) throws IOException {
                int shader = GLES20.glCreateShader(type);
                GLES20.glShaderSource(shader, source);
                GLES20.glCompileShader(shader);
                int[] success = new int[1];
                GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, success, 0);
                if (success[0] == 0) {
                    throw new IOException("Compilation GLSL : " + GLES20.glGetShaderInfoLog(shader));
                }
                return shader;
            }
        }
    }
}
