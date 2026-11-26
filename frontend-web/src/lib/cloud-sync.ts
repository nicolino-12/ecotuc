/**
 * EcoTuc Cloud Sync Service
 * 
 * Permite la sincronización en tiempo real de reportes de basurales e incidencias
 * entre múltiples dispositivos (ciudadanos en celular y operadores en PC).
 * 
 * Arquitectura de sincronización:
 * 1. Almacenamiento Local (localStorage): Garantiza respuesta instantánea y soporte offline.
 * 2. Capa de Sincronización en la Nube (Cloud Sync):
 *    - Descarga reportes creados por otros dispositivos.
 *    - Sube los nuevos reportes creados localmente.
 *    - Realiza una combinación bidireccional (merge) sin pérdida de datos.
 * 3. Si se configura NEXT_PUBLIC_API_URL remota, el sistema utiliza el backend central NestJS + PostgreSQL.
 */

import { type Report, getAllReports, saveAllReports, getReportStats } from './db';

// URL del bucket en la nube para sincronización multi-dispositivo de EcoTuc
const DEFAULT_CLOUD_SYNC_URL = 'https://kvdb.io/ecotuc_tucuman_prod_2026/reports';

export function getCloudSyncUrl(): string {
  if (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_CLOUD_SYNC_URL) {
    return process.env.NEXT_PUBLIC_CLOUD_SYNC_URL;
  }
  return DEFAULT_CLOUD_SYNC_URL;
}

/**
 * Descarga los reportes compartidos desde la nube con timeout seguro.
 */
export async function fetchRemoteReports(): Promise<Report[] | null> {
  try {
    const syncUrl = getCloudSyncUrl();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    const response = await fetch(syncUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      if (response.status === 404) {
        // El bucket aún no tiene datos subidos, es normal en el primer uso
        return [];
      }
      return null;
    }

    const data = await response.json();
    if (Array.isArray(data)) {
      return data;
    }
    return null;
  } catch (error) {
    // Falla silenciosa si no hay conexión a internet; sigue operando en modo local
    return null;
  }
}

/**
 * Sube la lista consolidada de reportes a la nube compartida.
 */
export async function pushRemoteReports(reports: Report[]): Promise<boolean> {
  try {
    const syncUrl = getCloudSyncUrl();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    const response = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(reports),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    return response.ok;
  } catch (error) {
    return false;
  }
}

/**
 * Combina reportes locales y remotos de forma inteligente:
 * - Si un reporte existe en ambos lados, conserva la versión más reciente (ej. RESUELTO, con cuadrilla o más votos).
 * - Incorpora nuevos reportes creados en otros dispositivos.
 * - Mantiene los reportes creados en este dispositivo.
 */
export function mergeReports(local: Report[], remote: Report[]): { merged: Report[]; hasNewChanges: boolean } {
  const map = new Map<string, Report>();
  let hasNewChanges = false;

  // 1. Agregar reportes locales
  for (const rep of local) {
    map.set(rep.id, rep);
  }

  // 2. Fusionar con reportes remotos
  for (const rem of remote) {
    const loc = map.get(rem.id);
    if (!loc) {
      // Es un reporte nuevo creado desde otro dispositivo
      map.set(rem.id, rem);
      hasNewChanges = true;
    } else {
      // Ambos dispositivos tienen el reporte; verificar si el remoto tiene actualizaciones más recientes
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

  // Ordenar por fecha descendente
  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return { merged, hasNewChanges };
}

/**
 * Ciclo completo de sincronización bidireccional:
 * 1. Lee reportes locales de localStorage.
 * 2. Descarga reportes de la nube compartida.
 * 3. Realiza la combinación (merge) de ambas fuentes.
 * 4. Actualiza localStorage y re-envía el consolidado a la nube.
 * Retorna la lista combinada actualizada.
 */
export async function syncLocalWithCloud(): Promise<{ reports: Report[]; isCloudConnected: boolean }> {
  const localReports = getAllReports();
  const remoteReports = await fetchRemoteReports();

  if (remoteReports === null) {
    // Sin conexión a la nube; usar exclusivamente almacenamiento local
    return { reports: localReports, isCloudConnected: false };
  }

  if (remoteReports.length === 0 && localReports.length > 0) {
    // La nube está vacía; subir los reportes locales existentes para inicializar
    await pushRemoteReports(localReports);
    return { reports: localReports, isCloudConnected: true };
  }

  const { merged, hasNewChanges } = mergeReports(localReports, remoteReports);

  // Guardar en almacenamiento local para tener disponibilidad offline inmediata
  saveAllReports(merged);

  // Si hubo reportes locales que no estaban en la nube, actualizar la nube
  if (merged.length > remoteReports.length || hasNewChanges) {
    pushRemoteReports(merged).catch(() => {});
  }

  return { reports: merged, isCloudConnected: true };
}
