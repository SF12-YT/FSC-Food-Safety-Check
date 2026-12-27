package com.fosch.org;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Private, on-device storage for contributor submissions.
 *
 * Each product submission or correction has its own parent row. Large JSON
 * payloads are split into small chunks so reading one record does not require
 * a single oversized CursorWindow cell. The original chunked key/value table
 * is retained only as a one-time migration source for existing installations.
 */
public final class LocalSubmissionDb extends SQLiteOpenHelper {
    private static final String DATABASE_NAME = "fosch_local_submissions.db";
    private static final int DATABASE_VERSION = 2;

    private static final String LEGACY_TABLE = "web_submission_data";
    private static final String RECORD_TABLE = "submission_records";
    private static final String CHUNK_TABLE = "submission_record_chunks";
    private static final int CHUNK_CHAR_LIMIT = 128 * 1024;

    private static final class RecordKey {
        final String id;
        final int expectedChunkCount;
        RecordKey(String id, int expectedChunkCount) {
            this.id = id;
            this.expectedChunkCount = expectedChunkCount;
        }
    }

    public LocalSubmissionDb(Context context) {
        super(context.getApplicationContext(), DATABASE_NAME, null, DATABASE_VERSION);
    }

    private static String typeForKey(String key) {
        if ("fosch-contrib".equals(key)) return "product";
        if ("fosch-corrections".equals(key)) return "correction";
        return null;
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS " + LEGACY_TABLE + " (" +
            "storage_key TEXT NOT NULL, " +
            "chunk_index INTEGER NOT NULL, " +
            "storage_value TEXT NOT NULL, " +
            "updated_at INTEGER NOT NULL, " +
            "PRIMARY KEY(storage_key, chunk_index))");
        createRecordTables(db);
    }

    private static void createRecordTables(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS " + RECORD_TABLE + " (" +
            "record_type TEXT NOT NULL, " +
            "record_id TEXT NOT NULL, " +
            "sort_index INTEGER NOT NULL, " +
            "updated_at INTEGER NOT NULL, " +
            "chunk_count INTEGER NOT NULL, " +
            "PRIMARY KEY(record_type, record_id))");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_submission_records_order " +
            "ON " + RECORD_TABLE + "(record_type, sort_index)");
        db.execSQL("CREATE TABLE IF NOT EXISTS " + CHUNK_TABLE + " (" +
            "record_type TEXT NOT NULL, " +
            "record_id TEXT NOT NULL, " +
            "chunk_index INTEGER NOT NULL, " +
            "record_chunk TEXT NOT NULL, " +
            "PRIMARY KEY(record_type, record_id, chunk_index))");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) {
            // Preserve web_submission_data until its contents have been copied
            // transactionally into the per-record tables on first access.
            createRecordTables(db);
        }
    }

    private static String readLegacyValue(SQLiteDatabase db, String key) {
        StringBuilder value = new StringBuilder();
        boolean found = false;
        try (Cursor cursor = db.query(LEGACY_TABLE, new String[]{"storage_value"},
                "storage_key=?", new String[]{key}, null, null, "chunk_index ASC")) {
            while (cursor.moveToNext()) {
                found = true;
                value.append(cursor.getString(0));
            }
        }
        return found ? value.toString() : null;
    }

    private static void writeChunks(SQLiteDatabase db, String type, String id, String json) {
        db.delete(CHUNK_TABLE, "record_type=? AND record_id=?", new String[]{type, id});
        int offset = 0;
        int chunkIndex = 0;
        do {
            int end = Math.min(json.length(), offset + CHUNK_CHAR_LIMIT);
            if (end < json.length() && end > offset &&
                Character.isHighSurrogate(json.charAt(end - 1)) &&
                Character.isLowSurrogate(json.charAt(end))) {
                end--;
            }
            ContentValues chunk = new ContentValues();
            chunk.put("record_type", type);
            chunk.put("record_id", id);
            chunk.put("chunk_index", chunkIndex++);
            chunk.put("record_chunk", json.substring(offset, end));
            if (db.insertOrThrow(CHUNK_TABLE, null, chunk) == -1) {
                throw new IllegalStateException("Could not store a submission payload chunk.");
            }
            offset = end;
        } while (offset < json.length());
    }

    private static int countChunks(String json) {
        int count = 0;
        int offset = 0;
        do {
            int end = Math.min(json.length(), offset + CHUNK_CHAR_LIMIT);
            if (end < json.length() && end > offset &&
                Character.isHighSurrogate(json.charAt(end - 1)) &&
                Character.isLowSurrogate(json.charAt(end))) {
                end--;
            }
            offset = end;
            count++;
        } while (offset < json.length());
        return count;
    }

    private static void putRecordLocked(SQLiteDatabase db, String type, String id,
            String json, int sortIndex) {
        ContentValues record = new ContentValues();
        record.put("record_type", type);
        record.put("record_id", id);
        record.put("sort_index", sortIndex);
        record.put("updated_at", System.currentTimeMillis());
        int chunks = countChunks(json);
        record.put("chunk_count", chunks);
        if (db.insertWithOnConflict(RECORD_TABLE, null, record, SQLiteDatabase.CONFLICT_REPLACE) == -1) {
            throw new IllegalStateException("Could not create the local submission record.");
        }
        writeChunks(db, type, id, json);
    }

    private static String recordId(JSONObject record) throws JSONException {
        String id = record.optString("id", "").trim();
        if (id.isEmpty()) throw new JSONException("A local submission is missing its record ID.");
        return id;
    }

    private static void migrateLegacyIfNeeded(SQLiteDatabase db, String key, String type) {
        try (Cursor count = db.rawQuery(
                "SELECT COUNT(*) FROM " + RECORD_TABLE + " WHERE record_type=?",
                new String[]{type})) {
            if (count.moveToFirst() && count.getLong(0) > 0) return;
        }

        String legacy = readLegacyValue(db, key);
        if (legacy == null) return;

        try {
            JSONArray records = new JSONArray(legacy);
            db.beginTransaction();
            try {
                for (int i = 0; i < records.length(); i++) {
                    JSONObject record = records.optJSONObject(i);
                    if (record == null) throw new JSONException("A legacy submission is not an object.");
                    putRecordLocked(db, type, recordId(record), record.toString(), i);
                }
                // Delete the old copy only after every record has been written.
                db.delete(LEGACY_TABLE, "storage_key=?", new String[]{key});
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
        } catch (JSONException error) {
            // Leave the legacy data untouched if it cannot be safely migrated.
            throw new IllegalStateException("Existing local submissions could not be migrated safely.", error);
        }
    }

    public synchronized String getRecordsAsJson(String key) {
        String type = typeForKey(key);
        if (type == null) return null;

        SQLiteDatabase db = getWritableDatabase();
        migrateLegacyIfNeeded(db, key, type);

        ArrayList<RecordKey> ids = new ArrayList<>();
        try (Cursor cursor = db.query(RECORD_TABLE, new String[]{"record_id", "chunk_count"},
                "record_type=?", new String[]{type}, null, null,
                "sort_index ASC, updated_at DESC, record_id ASC")) {
            while (cursor.moveToNext()) ids.add(new RecordKey(cursor.getString(0), cursor.getInt(1)));
        }

        JSONArray result = new JSONArray();
        for (RecordKey entry : ids) {
            StringBuilder json = new StringBuilder();
            int chunkCount = 0;
            try (Cursor cursor = db.query(CHUNK_TABLE, new String[]{"record_chunk"},
                    "record_type=? AND record_id=?",
                    new String[]{type, entry.id}, null, null, "chunk_index ASC")) {
                while (cursor.moveToNext()) {
                    json.append(cursor.getString(0));
                    chunkCount++;
                }
            }
            if (chunkCount != entry.expectedChunkCount) {
                throw new IllegalStateException("A local submission payload is incomplete.");
            }
            try {
                result.put(new JSONObject(json.toString()));
            } catch (JSONException error) {
                throw new IllegalStateException("A local submission payload could not be read.", error);
            }
        }
        return result.toString();
    }

    /**
     * Applies only changed records and deleted IDs in one transaction. The
     * ordered ID list preserves the array order expected by the existing UI.
     */
    public synchronized boolean applyChanges(String key, String upsertsJson,
            String deletesJson, String orderJson) {
        String type = typeForKey(key);
        if (type == null || upsertsJson == null || deletesJson == null || orderJson == null) return false;

        final JSONArray upserts;
        final JSONArray deletes;
        final JSONArray order;
        try {
            upserts = new JSONArray(upsertsJson);
            deletes = new JSONArray(deletesJson);
            order = new JSONArray(orderJson);
        } catch (JSONException error) {
            return false;
        }

        Set<String> orderedIds = new HashSet<>();
        for (int i = 0; i < order.length(); i++) {
            String id = order.optString(i, "").trim();
            if (id.isEmpty() || !orderedIds.add(id)) return false;
        }

        Set<String> upsertIds = new HashSet<>();
        for (int i = 0; i < upserts.length(); i++) {
            JSONObject record = upserts.optJSONObject(i);
            if (record == null) return false;
            try {
                String id = recordId(record);
                if (!upsertIds.add(id) || !orderedIds.contains(id)) return false;
            } catch (JSONException error) {
                return false;
            }
        }
        Set<String> deletedIds = new HashSet<>();
        for (int i = 0; i < deletes.length(); i++) {
            String id = deletes.optString(i, "").trim();
            if (id.isEmpty() || orderedIds.contains(id) || !deletedIds.add(id)) return false;
        }

        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < upserts.length(); i++) {
                JSONObject record = upserts.getJSONObject(i);
                String id = recordId(record);
                int sortIndex = indexOf(order, id);
                putRecordLocked(db, type, id, record.toString(), sortIndex);
            }

            for (String id : deletedIds) {
                db.delete(RECORD_TABLE, "record_type=? AND record_id=?", new String[]{type, id});
                db.delete(CHUNK_TABLE, "record_type=? AND record_id=?", new String[]{type, id});
            }

            Map<String, Integer> existingOrder = new HashMap<>();
            try (Cursor cursor = db.query(RECORD_TABLE,
                    new String[]{"record_id", "sort_index"},
                    "record_type=?", new String[]{type}, null, null, null)) {
                while (cursor.moveToNext()) existingOrder.put(cursor.getString(0), cursor.getInt(1));
            }
            if (existingOrder.size() != order.length()) {
                throw new IllegalStateException("The local submission order is incomplete.");
            }
            for (int i = 0; i < order.length(); i++) {
                String id = order.getString(i);
                Integer previousPosition = existingOrder.get(id);
                if (previousPosition == null) {
                    throw new IllegalStateException("A submission order entry is missing.");
                }
                if (previousPosition.intValue() != i) {
                    ContentValues position = new ContentValues();
                    position.put("sort_index", i);
                    int updated = db.update(RECORD_TABLE, position,
                        "record_type=? AND record_id=?", new String[]{type, id});
                    if (updated != 1) throw new IllegalStateException("A submission position could not be updated.");
                }
            }

            db.setTransactionSuccessful();
            return true;
        } catch (Exception error) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    private static int indexOf(JSONArray values, String target) {
        for (int i = 0; i < values.length(); i++) {
            if (target.equals(values.optString(i))) return i;
        }
        return -1;
    }

    /** Used only for first-run migration from a pre-existing browser copy. */
    public synchronized boolean replaceRecordsFromJson(String key, String json) {
        String type = typeForKey(key);
        if (type == null || json == null) return false;
        final JSONArray records;
        try {
            records = new JSONArray(json);
            for (int i = 0; i < records.length(); i++) {
                JSONObject record = records.optJSONObject(i);
                if (record == null) return false;
                recordId(record);
            }
        } catch (JSONException error) {
            return false;
        }

        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete(RECORD_TABLE, "record_type=?", new String[]{type});
            db.delete(CHUNK_TABLE, "record_type=?", new String[]{type});
            for (int i = 0; i < records.length(); i++) {
                JSONObject record = records.getJSONObject(i);
                putRecordLocked(db, type, recordId(record), record.toString(), i);
            }
            db.delete(LEGACY_TABLE, "storage_key=?", new String[]{key});
            db.setTransactionSuccessful();
            return true;
        } catch (Exception error) {
            return false;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized boolean removeRecords(String key) {
        String type = typeForKey(key);
        if (type == null) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete(RECORD_TABLE, "record_type=?", new String[]{type});
            db.delete(CHUNK_TABLE, "record_type=?", new String[]{type});
            db.delete(LEGACY_TABLE, "storage_key=?", new String[]{key});
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }
}
