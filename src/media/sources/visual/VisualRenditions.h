#pragma once

#include "VisualProvider.h"
#include <QNetworkAccessManager>
#include <functional>

/** Resolves actual HLS rendition dimensions before the page is filtered or cached. */
class VisualRenditions : public QObject
{
public:
    /** Accepts a single page and completion callback owned by the active search. */
    VisualRenditions(VisualPage page, std::function<void(VisualPage)> done, QObject *parent);
    /** Fetches up to four masters at once and completes when the page is verified. */
    void resolve();
private:
    /** Loads the playlist for one candidate and retains its exact video and audio locations. */
    void inspect(qsizetype index, const QUrl &url);
    VisualPage m_page;
    std::function<void(VisualPage)> m_done;
    QNetworkAccessManager m_network;
    qsizetype m_index = 0;
    int m_active = 0;
    bool m_failed = false;
};
