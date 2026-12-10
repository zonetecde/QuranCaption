#pragma once

#include <QVariantList>

namespace AlignmentCoverage {
/** Marks gaps and isolated references in chronological, corpus-validated alignment clips. */
void markIssues(QVariantList &clips);
}
