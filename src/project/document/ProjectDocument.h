#pragma once

#include <QVariant>

/** Owns the editable manifest while retaining variant types and optional fields. */
class ProjectDocument
{
public:
    /** Returns the current manifest or an empty map for a closed project. */
    const QVariantMap &manifest() const { return m_manifest; }
    /** Returns the UUID of the open project. */
    QString id() const { return m_manifest.value("id").toString(); }
    /** Returns the last durable revision. */
    qint64 revision() const { return m_manifest.value("revision").toLongLong(); }
    /** Replaces the document with a durable snapshot. */
    void replace(const QVariantMap &manifest) { m_manifest = manifest; }

private:
    QVariantMap m_manifest;
};
