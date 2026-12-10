#pragma once

#include <QObject>
#include <QVariantList>

struct AlignmentSettings;

/** Converts one timeline mix into timed Qur'an word ranges or predefined phrases. */
class AlignmentProvider : public QObject
{
    Q_OBJECT

public:
    using QObject::QObject;

    /** Reports whether a local engine is built for this platform. */
    static bool localAvailable();
    /** Constructs the selected provider for a single alignment job. */
    static AlignmentProvider *create(bool local, const AlignmentSettings &settings, QObject *parent);

    /** Starts processing the WAV file asynchronously. */
    virtual void start(const QString &wavPath) = 0;
    /** Stops processing and releases the active request. */
    virtual void cancel() = 0;

signals:
    /** Reports progress suitable for display during a request. */
    void progress(QString message);
    /** Completes the request with a diagnostic. */
    void failed(QString message);
    /** Delivers the ordered, timeline-relative subtitle candidates. */
    void finished(QVariantList cues);
};
