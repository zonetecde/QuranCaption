#pragma once

#include <QObject>
#include <QUrl>
#include <QVariant>

/** Reads and writes timed-text files for the editor. */
class SubtitleFile final : public QObject
{
    Q_OBJECT

public:
    using QObject::QObject;

    /** Reports whether the project has clips on an enabled subtitle track. */
    Q_INVOKABLE bool available(const QVariantMap &project) const;
    /** Saves SRT or WebVTT and returns a translated reason if publication fails. */
    Q_INVOKABLE QString save(const QVariantMap &project, const QUrl &destination, bool webVtt) const;
    /** Writes the project markers as a chronological chapter list. */
    Q_INVOKABLE QString saveChapters(const QVariantMap &project, const QUrl &destination) const;
    /** Reads SubRip cues or reports the reason the source cannot be imported. */
    Q_INVOKABLE QVariantMap readSrt(const QUrl &source) const;
};
