import type { SongCategory } from '@/constants/categories';
import type { HymnalEntry } from '@/music/hymnalImport';
import api from './api';

export interface SongItem {
  type: 'chord' | 'lyric';
  value: string;
}

export interface SongLine {
  items: SongItem[];
}

export interface SongSection {
  type: string;
  lines: SongLine[];
}

export interface SongStructure {
  sections: SongSection[];
}

export interface SongVersion {
  id: string;
  structureJson: SongStructure;
  createdAt: string;
}

export interface Song {
  id: string;
  title: string;
  originalKey: string;
  author?: string | null;
  category?: SongCategory | null;
  createdAt: string;
  versions: SongVersion[];
}

export interface CreateSongPayload {
  title: string;
  originalKey: string;
  author?: string;
  category?: SongCategory | null;
  structureJson: SongStructure;
}

export interface UpdateSongPayload {
  title?: string;
  originalKey?: string;
  author?: string;
  category?: SongCategory | null;
  structureJson?: SongStructure;
}

export async function getSongs(): Promise<Song[]> {
  const { data } = await api.get<Song[]>('/songs');
  return data;
}

export async function getSong(id: string): Promise<Song> {
  const { data } = await api.get<Song>(`/songs/${id}`);
  return data;
}

export async function createSong(payload: CreateSongPayload): Promise<Song> {
  const { data } = await api.post<Song>('/songs', payload);
  return data;
}

export async function updateSong(id: string, payload: UpdateSongPayload): Promise<Song> {
  const { data } = await api.put<Song>(`/songs/${id}`, payload);
  return data;
}

export async function deleteSong(id: string): Promise<Song> {
  const { data } = await api.delete<Song>(`/songs/${id}`);
  return data;
}

/** A picked PDF: a uri on Android/iOS, a File on the web. */
export interface PickedPdf {
  uri: string;
  name: string;
  mimeType?: string | null;
  file?: Blob | null;
}

/**
 * Sends a hymnal PDF to be split into hymns (admins only). Nothing is saved:
 * the app converts and shows them for review first.
 */
export async function readHymnalPdf(pdf: PickedPdf): Promise<HymnalEntry[]> {
  const form = new FormData();
  if (pdf.file) {
    form.append('file', pdf.file, pdf.name);
  } else {
    // React Native's FormData takes a file as { uri, name, type }.
    form.append('file', { uri: pdf.uri, name: pdf.name, type: pdf.mimeType ?? 'application/pdf' } as unknown as Blob);
  }
  const { data } = await api.post<{ hymns: HymnalEntry[] }>('/songs/import/pdf', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    // A long hymnal takes a few seconds to read, more if the API was asleep.
    timeout: 120_000,
  });
  return data.hymns;
}

/** Most songs per request (the API limit). */
export const BULK_BATCH_SIZE = 25;

/** Saves many songs at once (admins only); titles that already exist are skipped. */
export async function createSongsBulk(
  songs: CreateSongPayload[],
): Promise<{ created: number; skipped: string[] }> {
  const { data } = await api.post<{ created: number; skipped: string[] }>(
    '/songs/bulk',
    { songs, skipExisting: true },
    { timeout: 60_000 },
  );
  return data;
}
