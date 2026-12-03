#pragma once

#include <QColor>
#include <QList>
#include <QObject>
#include <QSize>
#include <QString>
#include <QUrl>
#include <QVariant>

class QThread;

/** Supplies a private media source and the beginning of its visible interval. */
struct Mp4Source {
    QUrl url;
    qint64 inUs = 0;
};

/** Describes the picture and sound sources active in one project interval. */
struct Mp4Segment {
    qint64 inUs = 0;
    qint64 outUs = 0;
    Mp4Source picture;
    QList<Mp4Source> audio;
};

/** Encodes project intervals into one MP4 with a shared canvas and PCM mix. */
class Mp4Encoder final : public QObject
{
    Q_OBJECT

public:
    /** Creates an encoder for one export job. */
    explicit Mp4Encoder(QObject *parent = nullptr);
    /** Stops an outstanding job before destroying its thread. */
    ~Mp4Encoder() override;

    /** Starts encoding into a new private temporary file. */
    void start(const QList<Mp4Segment> &segments, const QUrl &temporaryOutput, const QVariantList &clips,
               const QSize &canvas, double fps, const QColor &background);
    /** Requests cancellation and lets the recording backend close the file. */
    void cancel();

signals:
    /** Reports encoded progress in the range [0, 1]. */
    void progressChanged(double progress);
    /** Reports the result after closing the temporary file, with an empty ID on success. */
    void finished(const QString &errorId);

private:
    QThread *m_thread = nullptr;
    bool m_cancelled = false;
};
