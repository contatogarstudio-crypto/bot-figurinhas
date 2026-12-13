import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationState
} from '@whiskeysockets/baileys';

import type { Pool } from 'pg';

let pool: Pool | undefined;

export async function usePostgresAuthState(
  connectionString: string
) {
  if (!pool) {
    const { Pool } = await import('pg');

    pool = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 10000
    });

    pool.on('error', () => {
      console.error('[PostgreSQL] Erro de conexao');
    });
  }

  const db = pool;

  await db.query(`
    CREATE TABLE IF NOT EXISTS wa_auth_state (
      category TEXT NOT NULL,
      entry_id TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (category, entry_id)
    )
  `);

  const stored = await db.query(
    `SELECT value FROM wa_auth_state
     WHERE category = $1 AND entry_id = $2`,
    ['creds', 'current']
  );

  const creds = stored.rows.length
    ? JSON.parse(stored.rows[0].value, BufferJSON.reviver)
    : initAuthCreds();

  const state: AuthenticationState = {
    creds,
    keys: {
      async get(type, ids) {
        const result: Record<string, any> = {};

        if (!ids.length) return result;

        const rows = await db.query(
          `SELECT entry_id, value FROM wa_auth_state
           WHERE category = $1
           AND entry_id = ANY($2::text[])`,
          [type, ids]
        );

        for (const row of rows.rows) {
          let value = JSON.parse(
            row.value,
            BufferJSON.reviver
          );

          if (type === 'app-state-sync-key') {
            value =
              proto.Message.AppStateSyncKeyData.fromObject(value);
          }

          result[row.entry_id] = value;
        }

        return result;
      },

      async set(data) {
        const client = await db.connect();

        try {
          await client.query('BEGIN');

          for (const [type, entries] of Object.entries(data)) {
            for (const [id, value] of Object.entries(entries ?? {})) {
              if (value == null) {
                await client.query(
                  `DELETE FROM wa_auth_state
                   WHERE category = $1 AND entry_id = $2`,
                  [type, id]
                );
              } else {
                await client.query(
                  `INSERT INTO wa_auth_state
                   (category, entry_id, value)
                   VALUES ($1, $2, $3)
                   ON CONFLICT (category, entry_id)
                   DO UPDATE SET value = EXCLUDED.value`,
                  [type, id, JSON.stringify(value, BufferJSON.replacer)]
                );
              }
            }
          }

          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      }
    }
  };

  async function saveCreds() {
    await db.query(
      `INSERT INTO wa_auth_state
       (category, entry_id, value)
       VALUES ($1, $2, $3)
       ON CONFLICT (category, entry_id)
       DO UPDATE SET value = EXCLUDED.value`,
      ['creds', 'current', JSON.stringify(state.creds, BufferJSON.replacer)]
    );
  }

  console.log('[PostgreSQL] Armazenamento de sessao pronto');

  return { state, saveCreds };
}
