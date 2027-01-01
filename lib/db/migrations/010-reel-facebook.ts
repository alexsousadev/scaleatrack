import type { Client } from '@libsql/client'

/** Mesmo reel tambem na Pagina do Facebook, com situacao propria. */
export async function up(db: Client) {
  const columns = await db.execute(`PRAGMA table_info(reel_jobs)`)
  for (const name of ['fb_status', 'fb_video_id', 'fb_permalink', 'fb_error']) {
    if (!columns.rows.some((c: any) => c.name === name)) await db.execute(`ALTER TABLE reel_jobs ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`)
  }
}
