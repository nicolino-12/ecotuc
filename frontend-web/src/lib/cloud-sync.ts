/**
 * EcoTuc Cloud Sync Service (Supabase REST)
 * 
 * Sincroniza en tiempo real los reportes de basurales e incidencias
 * entre múltiples dispositivos (ciudadanos en celular y operadores en PC)
 * utilizando Supabase PostgreSQL REST API con respaldo en localStorage.
 */

import { type Report, getAllReports, saveAllReports } from './db';

const SUPABASE_REST_URL =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_URL
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, '')}/rest/v1/reports`
    : 'https://ceuagrewcuzfpkwvspjv.supabase.co/rest/v1/reports');

const SUPABASE_ANON_KEY =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNldWFncmV3Y3V6ZnBrd3ZzcGp2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3MDk2MzAsImV4cCI6MjExMTI4NTYzMH0.dQK9piE7MnpP7Uz3Q1IHhd6nY0d3rICWAR82rY_bKi4';

function getSupabaseHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

/**
 * Descarga todos los reportes desde Supabase con timeout seguro.
 */
export async function fetchRemoteReports(): Promise<Report[] | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(`${SUPABASE_REST_URL}?select=*&order=createdAt.desc`, {
      method: 'GET',
      headers: getSupabaseHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    if (Array.isArray(data)) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sube o actualiza (upsert) la lista de reportes en Supabase.
 */
export async function pushRemoteReports(reports: Report[]): Promise<boolean> {
  if (!reports || reports.length === 0) return true;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const sanitized = reports.map((r) => ({
      id: r.id,
      category: r.category,
      description: r.description ?? null,
      imageUrl: r.imageUrl ?? null,
      latitude: r.latitude,
      longitude: r.longitude,
      priority: r.priority,
      priorityScore: r.priorityScore ?? 50,
      status: r.status ?? 'PENDIENTE',
      crewId: r.crewId ?? null,
      observations: r.observations ?? null,
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt ?? null,
      cleanedImageUrl: r.cleanedImageUrl ?? null,
      citizenEmail: r.citizenEmail ?? null,
      citizenName: r.citizenName ?? null,
      upvotes: r.upvotes ?? 0,
      supportedBy: Array.isArray(r.supportedBy) ? r.supportedBy : [],
      isDemo: Boolean(r.isDemo),
      isDraft: Boolean(r.isDraft),
    }));

    const response = await fetch(SUPABASE_REST_URL, {
      method: 'POST',
      headers: getSupabaseHeaders({
        Prefer: 'resolution=merge-duplicates',
      }),
      body: JSON.stringify(sanitized),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Elimina un reporte específico en Supabase.
 */
export async function deleteRemoteReport(reportId: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(`${SUPABASE_REST_URL}?id=eq.${encodeURIComponent(reportId)}`, {
      method: 'DELETE',
      headers: getSupabaseHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Combina reportes locales y remotos de forma inteligente.
 */
export function mergeReports(local: Report[], remote: Report[]): { merged: Report[]; hasNewChanges: boolean } {
  const map = new Map<string, Report>();
  let hasNewChanges = false;

  for (const rep of local) {
    map.set(rep.id, rep);
  }

  for (const rem of remote) {
    const loc = map.get(rem.id);
    if (!loc) {
      map.set(rem.id, rem);
      hasNewChanges = true;
    } else {
      const locResolved = ['RESUELTO', 'CERRADO'].includes(loc.status);
      const remResolved = ['RESUELTO', 'CERRADO'].includes(rem.status);

      if (!locResolved && remResolved) {
        map.set(rem.id, rem);
        hasNewChanges = true;
      } else if (rem.crewId && !loc.crewId) {
        map.set(rem.id, rem);
        hasNewChanges = true;
      } else if ((rem.upvotes || 0) > (loc.upvotes || 0)) {
        map.set(rem.id, {
          ...loc,
          upvotes: rem.upvotes,
          supportedBy: Array.from(new Set([...(loc.supportedBy || []), ...(rem.supportedBy || [])])),
        });
        hasNewChanges = true;
      }
    }
  }

  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return { merged, hasNewChanges };
}

/**
 * Ciclo completo de sincronización bidireccional con Supabase.
 */
export async function syncLocalWithCloud(): Promise<{ reports: Report[]; isCloudConnected: boolean }> {
  const localReports = getAllReports();
  const remoteReports = await fetchRemoteReports();

  if (remoteReports === null) {
    return { reports: localReports, isCloudConnected: false };
  }

  if (remoteReports.length === 0 && localReports.length > 0) {
    await pushRemoteReports(localReports);
    return { reports: localReports, isCloudConnected: true };
  }

  const { merged, hasNewChanges } = mergeReports(localReports, remoteReports);

  saveAllReports(merged);

  if (merged.length > remoteReports.length || hasNewChanges) {
    pushRemoteReports(merged).catch(() => {});
  }

  return { reports: merged, isCloudConnected: true };
}
