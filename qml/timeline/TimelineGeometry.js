.pragma library

/**
 * Converts elapsed project time into a horizontal distance at the current scale.
 * @param {number} timeUs The elapsed project time in microseconds.
 * @param {number} pixelsPerSecond The timeline scale.
 * @returns {number} The horizontal distance in pixels.
 */
function timeToPixels(timeUs, pixelsPerSecond) {
    return timeUs * pixelsPerSecond / 1000000
}

/**
 * Converts a horizontal distance into elapsed project time.
 * @param {number} pixels The distance from the timeline origin.
 * @param {number} pixelsPerSecond The timeline scale.
 * @returns {number} The unrounded elapsed project time in microseconds.
 */
function pixelsToTime(pixels, pixelsPerSecond) {
    return pixels * 1000000 / pixelsPerSecond
}

/**
 * Finds the nearest marker or clip edge in the requested direction.
 * @param {Array<Object>} markers Markers in the project.
 * @param {Array<Object>} clips Clips in the project.
 * @param {number} positionUs The playhead position in microseconds.
 * @param {boolean} forward Whether to look after the playhead.
 * @returns {number} The neighboring time in microseconds, or -1 when absent.
 */
function neighboringPoint(markers, clips, positionUs, forward) {
    const time = Math.round(positionUs)
    const candidates = markers.map(marker => marker.timeUs)
    for (const clip of clips)
        candidates.push(clip.inUs, clip.outUs)
    return candidates.reduce((nearest, point) => {
        if (forward ? point <= time : point >= time)
            return nearest
        if (nearest < 0 || (forward ? point < nearest : point > nearest))
            return point
        return nearest
    }, -1)
}
