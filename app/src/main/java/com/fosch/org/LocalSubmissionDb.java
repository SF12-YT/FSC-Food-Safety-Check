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
 */
public final class LocalSubmissionDb extends SQLiteOpenHelper {
    private static final String DATABASE_NAME = "fosch_local_submissions.db";
    private static final int DATABASE_VERSION = 1;
    private static final String TABLE = "web_submission_data";

    public LocalSubmissionDb(Context context) {
        super(context.getApplicationContext(), DATABASE_NAME, null, DATABASE_VERSION);
    }

    private static boolean isSupportedKey(String key) {
        return "fosch-contrib".equals(key) || "fosch-corrections".equals(key);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE " + TABLE + " (" +
            "storage_key TEXT NOT NULL PRIMARY KEY, " +
            "storage_value TEXT NOT NULL, " +
            "updated_at INTEGER NOT NULL)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // Keep contributor data intact when the storage schema is extended.
    }

    public synchronized String get(String key) {
        if (!isSupportedKey(key)) return null;
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor cursor = db.query(TABLE, new String[]{"storage_value"},
                "storage_key=?", new String[]{key}, null, null, null, "1")) {
            return cursor.moveToFirst() ? cursor.getString(0) : null;
        }
    }

    public synchronized boolean put(String key, String value) {
        if (!isSupportedKey(key) || value == null) return false;
        ContentValues values = new ContentValues();
        values.put("storage_key", key);
        values.put("storage_value", value);
        values.put("updated_at", System.currentTimeMillis());
        return getWritableDatabase().insertWithOnConflict(
            TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE) != -1;
    }

    public synchronized boolean remove(String key) {
        if (!isSupportedKey(key)) return false;
        getWritableDatabase().delete(TABLE, "storage_key=?", new String[]{key});
        return true;
    }
}
