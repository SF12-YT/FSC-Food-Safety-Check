package com.fosch.org;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

/**
 * Durable storage for contributor records that are too large for WebView localStorage.
 * Only the two public submission queues are accepted; unrelated browser preferences
 * remain in the normal WebView storage area.
 *
 * Values are split into small ordered chunks so a large JSON array never has to fit
 * inside a single SQLite CursorWindow cell when it is read back into the WebView.
 */
public final class LocalSubmissionDb extends SQLiteOpenHelper {
    private static final String DATABASE_NAME = "fosch_local_submissions.db";
    private static final int DATABASE_VERSION = 1;
    private static final String TABLE = "web_submission_data";
    private static final int CHUNK_CHAR_LIMIT = 128 * 1024;

    public LocalSubmissionDb(Context context) {
        super(context.getApplicationContext(), DATABASE_NAME, null, DATABASE_VERSION);
    }

    private static boolean isSupportedKey(String key) {
        return "fosch-contrib".equals(key) || "fosch-corrections".equals(key);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE " + TABLE + " (" +
            "storage_key TEXT NOT NULL, " +
            "chunk_index INTEGER NOT NULL, " +
            "storage_value TEXT NOT NULL, " +
            "updated_at INTEGER NOT NULL, " +
            "PRIMARY KEY(storage_key, chunk_index))");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // Keep contributor data intact when the storage schema is extended.
    }

    public synchronized String get(String key) {
        if (!isSupportedKey(key)) return null;
        SQLiteDatabase db = getReadableDatabase();
        StringBuilder value = new StringBuilder();
        boolean found = false;
        try (Cursor cursor = db.query(TABLE, new String[]{"storage_value"},
                "storage_key=?", new String[]{key}, null, null, "chunk_index ASC")) {
            while (cursor.moveToNext()) {
                found = true;
                value.append(cursor.getString(0));
            }
        }
        return found ? value.toString() : null;
    }

    public synchronized boolean put(String key, String value) {
        if (!isSupportedKey(key) || value == null) return false;
        SQLiteDatabase db = getWritableDatabase();
        long updatedAt = System.currentTimeMillis();
        db.beginTransaction();
        try {
            db.delete(TABLE, "storage_key=?", new String[]{key});
            int offset = 0;
            int chunkIndex = 0;
            do {
                int end = Math.min(value.length(), offset + CHUNK_CHAR_LIMIT);
                // Do not split a UTF-16 surrogate pair between adjacent SQLite rows.
                if (end < value.length() && end > offset &&
                    Character.isHighSurrogate(value.charAt(end - 1)) &&
                    Character.isLowSurrogate(value.charAt(end))) {
                    end--;
                }
                ContentValues values = new ContentValues();
                values.put("storage_key", key);
                values.put("chunk_index", chunkIndex++);
                values.put("storage_value", value.substring(offset, end));
                values.put("updated_at", updatedAt);
                if (db.insertWithOnConflict(TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE) == -1) {
                    return false;
                }
                offset = end;
            } while (offset < value.length());
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized boolean remove(String key) {
        if (!isSupportedKey(key)) return false;
        getWritableDatabase().delete(TABLE, "storage_key=?", new String[]{key});
        return true;
    }
}
