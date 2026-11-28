/**
 * Simple in-memory rate limiter using a sliding-window approach.
 * Limits each Telegram user to MAX_REQUESTS per WINDOW_MS milliseconds.
 */

const MAX_REQUESTS = 5;       // max commands allowed per window
const WINDOW_MS = 60 * 1000;  // 1 minute window

// Map<telegramId, timestamp[]>
const userTimestamps = new Map();

/**
 * Check whether the given telegramId is within rate limits.
 * @param {string|number} telegramId
 * @returns {{ allowed: boolean, remaining: number, retryAfterSeconds: number }}
 */
function checkRateLimit(telegramId) {
    const id = String(telegramId);
    const now = Date.now();

    // Retrieve or initialize the timestamps queue for this user
    const timestamps = (userTimestamps.get(id) || []).filter(t => now - t < WINDOW_MS);

    if (timestamps.length >= MAX_REQUESTS) {
        // User has hit the limit — tell them how long to wait
        const oldestInWindow = timestamps[0];
        const retryAfterMs = WINDOW_MS - (now - oldestInWindow);
        userTimestamps.set(id, timestamps);
        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: Math.ceil(retryAfterMs / 1000)
        };
    }

    timestamps.push(now);
    userTimestamps.set(id, timestamps);

    return {
        allowed: true,
        remaining: MAX_REQUESTS - timestamps.length,
        retryAfterSeconds: 0
    };
}

module.exports = { checkRateLimit };
