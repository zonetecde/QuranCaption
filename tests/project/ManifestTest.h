#pragma once

#include <QObject>

class ManifestTest : public QObject
{
    Q_OBJECT

private slots:
    /** Covers each orientation and both creation workflows. */
    void createsAndReopens_data();
    /** Verifies UUID isolation, the stored v1 fields and the result of restarting the store. */
    void createsAndReopens();
    /** Checks that rejected creation inputs never write a project or replace the active selection. */
    void rejectsInvalidCreation();
    /** Reopens the documented minimal v1 file even when a temporary file remains. */
    void opensOriginalMinimalManifest();
    /** Opens the imported bin of a project before the asset is placed on its timeline. */
    void opensImportedMedia();
    /** Opens an earlier V4 project and ignores its former preset without rewriting it. */
    void ignoresLegacyProjectPreset();
    /** Supplies corrupt, incompatible and mismatched project manifests. */
    void rejectsInvalidManifests_data();
    /** Ensures rejected content stays out of the library and remains intact on disk. */
    void rejectsInvalidManifests();
};
