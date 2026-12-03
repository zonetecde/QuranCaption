package org.qurancaption.exportbench;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

public final class MainActivity extends Activity {
    private static final String TAG = "QCExportBench";
    private Button one;
    private Button ten;
    private Button share;
    private TextView status;
    private ProgressBar progress;
    private BenchmarkExport.Result latest;

    /** Builds the offline export test controls and status display. */
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(dp(20), dp(28), dp(20), dp(24));
        layout.setBackgroundColor(Color.rgb(25, 27, 31));
        scroll.addView(layout);

        layout.addView(label("Quran Caption V4", 26));
        layout.addView(label("Test d’export vidéo\n1080 × 1920 · 30 i/s · H.264 / AAC", 16));
        one = button(layout, "Exporter 1 min", () -> startExport(1));
        ten = button(layout, "Exporter 10 min", () -> startExport(10));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setVisibility(View.GONE);
        layout.addView(progress);
        status = label("Garde l’application ouverte pendant l’export.", 16);
        status.setTextIsSelectable(true);
        layout.addView(status);
        share = button(layout, "Partager le MP4", this::shareResult);
        share.setVisibility(View.GONE);
        setContentView(scroll);
    }

    /** Creates a readable status or heading label. */
    private TextView label(String content, int size) {
        TextView view = new TextView(this);
        view.setText(content);
        view.setTextSize(size);
        view.setTextColor(Color.WHITE);
        view.setPadding(0, dp(8), 0, dp(12));
        return view;
    }

    /** Adds a wide action button to the test layout. */
    private Button button(LinearLayout layout, String caption, Runnable action) {
        Button view = new Button(this);
        view.setText(caption);
        view.setAllCaps(false);
        view.setOnClickListener(clicked -> action.run());
        layout.addView(view, new LinearLayout.LayoutParams(-1, dp(56)));
        return view;
    }

    /** Converts a display-independent size to physical pixels. */
    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    /** Starts a single export in the background with the screen kept awake. */
    private void startExport(int minutes) {
        int frames = minutes * 60 * 30;
        one.setEnabled(false);
        ten.setEnabled(false);
        latest = null;
        share.setVisibility(View.GONE);
        progress.setMax(frames);
        progress.setProgress(0);
        progress.setIndeterminate(true);
        progress.setVisibility(View.VISIBLE);
        status.setText("Préparation des médias…");
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        new Thread(() -> performExport(minutes, frames), "QC-V4-export").start();
    }

    /** Runs the test and posts the outcome to the activity. */
    private void performExport(int minutes, int frames) {
        try {
            BenchmarkExport.Result result = BenchmarkExport.run(getApplicationContext(), minutes,
                    done -> reportProgress(done, frames));
            Log.i(TAG, String.format(Locale.ROOT, "PASS minutes=%d elapsed_ms=%d codec=%s model=%s",
                    minutes, result.elapsedMs, result.codec, Build.MODEL));
            runOnUiThread(() -> showResult(minutes, result));
        } catch (Exception error) {
            Log.e(TAG, "Export de " + minutes + " min interrompu", error);
            runOnUiThread(() -> showResult(minutes, null));
            runOnUiThread(() -> status.setText("Échec de l’export\n" + error));
        }
    }

    /** Updates visible progress at most once per second of rendered content. */
    private void reportProgress(int done, int frames) {
        if (done == 0 || done == 1 || done == frames || done % 30 == 0) {
            runOnUiThread(() -> {
                progress.setIndeterminate(done == 0);
                progress.setProgress(done);
                if (done == 0) {
                    status.setText("Mixage et encodage de l’audio…");
                } else if (done == frames) {
                    status.setText("Finalisation du MP4…");
                } else {
                    status.setText(String.format(Locale.FRANCE, "Composition et encodage vidéo · %d %%",
                            done * 100 / frames));
                }
            });
        }
    }

    /** Displays the elapsed time, selected video encoder and saved file. */
    private void showResult(int minutes, BenchmarkExport.Result result) {
        one.setEnabled(true);
        ten.setEnabled(true);
        progress.setVisibility(View.GONE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (result != null) {
            latest = result;
            status.setText(String.format(Locale.FRANCE,
                    "%d min exportée%s en %.2f s (×%.2f)\nH.264 : %s\n\nTéléchargements/QuranCaption/%s",
                    minutes, minutes == 1 ? "" : "s", result.elapsedMs / 1000.0,
                    minutes * 60_000.0 / Math.max(1, result.elapsedMs), result.codec, result.fileName));
            share.setVisibility(View.VISIBLE);
        }
    }

    /** Shares the completed file using the operating system's file chooser. */
    private void shareResult() {
        if (latest == null) {
            return;
        }
        Intent intent = new Intent(Intent.ACTION_SEND).setType("video/mp4");
        intent.putExtra(Intent.EXTRA_STREAM, latest.uri);
        intent.setClipData(ClipData.newRawUri(latest.fileName, latest.uri));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(intent, "Partager l’export"));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Aucune application de partage disponible.", Toast.LENGTH_SHORT).show();
        }
    }
}
