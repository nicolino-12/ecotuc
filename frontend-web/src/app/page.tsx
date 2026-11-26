"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { 
  Trash2, AlertTriangle, Users, CheckCircle, Clock, MapPin, 
  ListFilter, ShieldAlert, PlusCircle, Smartphone, Map as MapIcon, 
  ClipboardList, LogOut, Send, Camera, User, Lock, Mail, Check, HelpCircle, Info,
  Database, RefreshCw, Eye, Phone, Home, Flame, BarChart3, AlertCircle, ArrowRight,
  Wrench, ChevronDown, Navigation, Loader2
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { io } from 'socket.io-client';
import AnalyticsDashboard from '../components/AnalyticsDashboard';

// Base de datos local persistente
import { 
  initDB, getAllReports, getAllCrews, addReport, getReportStats, 
  saveAllReports, saveAllCrews, getReportsByEmail, resetDB,
  loginUser, registerUser, supportReport, loadDemoData, clearDemoData,
  updateReport, getDraftReports,
  type Report, type Crew
} from '../lib/db';
import { syncLocalWithCloud, pushRemoteReports, deleteRemoteReport } from '../lib/cloud-sync';

// Cargar dinámicamente componentes Leaflet
const MapDashboard = dynamic(() => import('../components/MapDashboard'), { 
  ssr: false,
  loading: () => <div className="h-[500px] bg-card flex items-center justify-center rounded-2xl text-gray-300">Cargando mapa de operaciones...</div>
});

// Helper para hacer click en el mapa en el portal del ciudadano
const MapSelector = dynamic(() => import('../components/MapSelector'), { 
  ssr: false,
  loading: () => <div className="h-64 bg-black/20 animate-pulse rounded-xl border border-white/5 flex items-center justify-center text-xs text-gray-300">Cargando mapa interactivo...</div>
});

import CrewsPanel from '../components/CrewsPanel';
import ReportsTable from '../components/ReportsTable';
import AIWasteScanner from '../components/AIWasteScanner';
import ExecutiveReportModal from '../components/ExecutiveReportModal';

export default function AppContainer() {
  // Estado de sesión
  const [user, setUser] = useState<any | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginRole, setLoginRole] = useState<'OPERATOR' | 'CITIZEN'>('OPERATOR');

  // Estados de registro y autenticación
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Campos de registro
  const [regFullName, setRegFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regRole, setRegRole] = useState<'OPERATOR' | 'CITIZEN'>('CITIZEN');

  // Estados de datos generales
  const [reports, setReports] = useState<Report[]>([]);
  const [crews, setCrews] = useState<Crew[]>([]);
  const [activeTab, setActiveTab] = useState<'map' | 'crews' | 'table' | 'analytics'>('map');
  const [selectedReport, setSelectedReport] = useState<any>(null);
  const [apiOnline, setApiOnline] = useState<boolean>(false);
  const [toasts, setToasts] = useState<any[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    open: 0,
    closed: 0,
    urgent: 0,
    activeCrews: 0
  });

  // Mensaje informativo temporal sobre demo
  const [demoMessage, setDemoMessage] = useState<string | null>(null);

  // Estados del formulario del ciudadano web
  const [citCategory, setCitCategory] = useState<string>('BASURAL');
  const [citDesc, setCitDesc] = useState<string>('');
  const [customPhoto, setCustomPhoto] = useState<string | null>(null);
  const [customFile, setCustomFile] = useState<File | null>(null);
  const [locationInput, setLocationInput] = useState<string>('');
  const [locationFeedback, setLocationFeedback] = useState<string>('');
  const [citCoords, setCitCoords] = useState<{ lat: number; lng: number }>({
    lat: -26.828372,
    lng: -65.222312
  });
  const [isLocationConfirmed, setIsLocationConfirmed] = useState<boolean>(true);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [submittedReport, setSubmittedReport] = useState<Report | null>(null);
  const [isSyncingDrafts, setIsSyncingDrafts] = useState(false);

  // Vista del ciudadano: mis reportes vs nuevo reporte
  const [citizenView, setCitizenView] = useState<'new' | 'my_reports'>('new');
  const [citizenReportFilter, setCitizenReportFilter] = useState<'mine' | 'all'>('mine');

  // Filtros globales de métricas para el dashboard de operador
  const [metricFilter, setMetricFilter] = useState<string>('ALL');

  // Modales de mejoras de alto impacto
  const [showExecutiveReport, setShowExecutiveReport] = useState(false);
  const [showDevToolsMenu, setShowDevToolsMenu] = useState(false);
  const { toast } = useToast();

  const categoryDistribution = useMemo(() => {
    const counts: Record<string, number> = {
      BASURAL: 0,
      ALCANTARILLA: 0,
      ESCOMBROS: 0,
      PELIGROSO: 0,
      OTROS: 0,
    };
    
    reports.forEach(r => {
      if (counts[r.category] !== undefined) {
        counts[r.category]++;
      } else {
        counts.OTROS++;
      }
    });

    const total = reports.length || 1;

    return Object.entries(counts).map(([cat, val]) => ({
      category: cat,
      count: val,
      percentage: (val / total) * 100
    })).sort((a, b) => b.count - a.count);
  }, [reports]);

  // Solo usar URL remota configurada explícitamente. Si no hay variable de entorno remota válida, NO apuntar a localhost ni hacer llamadas locales.
  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL || '';
  const hasRemoteApi = Boolean(rawApiUrl && !rawApiUrl.includes('localhost') && !rawApiUrl.includes('127.0.0.1'));
  const backendUrl = hasRemoteApi ? rawApiUrl : '';

  const getImageUrl = (url: string) => {
    if (!url) return 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?w=600&auto=format&fit=crop';
    if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    if (!hasRemoteApi) return 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?w=600&auto=format&fit=crop';
    const cleanBackendUrl = backendUrl.replace('/api', '');
    return `${cleanBackendUrl}${url}`;
  };

  // Cargar datos desde la DB local y sincronizar con la nube (o backend si está online Y hay URL remota configurada)
  const loadData = useCallback(async () => {
    // Si no hay API remota NestJS configurada, usar sincronización en la nube multi-dispositivo con respaldo local
    if (!hasRemoteApi) {
      const localReports = getAllReports();
      const localCrews = getAllCrews();
      const localStats = getReportStats();

      // Carga inmediata de datos locales para cero latencia
      setReports(localReports);
      setCrews(localCrews);
      setStats(localStats);

      // Sincronización transparente en segundo plano con la nube compartida
      try {
        const { reports: syncedReports, isCloudConnected } = await syncLocalWithCloud();
        setReports(syncedReports);
        setStats(getReportStats());
        setApiOnline(isCloudConnected);
      } catch {
        setApiOnline(false);
      }
      return;
    }

    try {
      const resReports = await fetch(`${backendUrl}/reports`);
      if (!resReports.ok) throw new Error();
      const dataReports = await resReports.json();
      
      const resCrews = await fetch(`${backendUrl}/crews`);
      const dataCrews = await resCrews.json();

      const resStats = await fetch(`${backendUrl}/reports/stats`);
      const dataStats = await resStats.json();

      setReports(dataReports);
      setCrews(dataCrews);
      setStats({
        total: dataStats.total,
        open: dataStats.open,
        closed: dataStats.closed,
        urgent: dataStats.urgent,
        activeCrews: dataStats.activeCrews
      });
      setApiOnline(true);
    } catch {
      // ===== MODO LOCAL OFFLINE: Leer desde localStorage =====
      const localReports = getAllReports();
      const localCrews = getAllCrews();
      const localStats = getReportStats();

      setReports(localReports);
      setCrews(localCrews);
      setStats(localStats);
      setApiOnline(false);
    }
  }, [backendUrl, hasRemoteApi]);

  // Inicializar la base de datos local al cargar la app
  useEffect(() => {
    initDB();
  }, []);

  const addToast = useCallback((report: any) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => {
      if (prev.some(t => t.report.id === report.id || String(t.report.id) === String(report.id))) return prev;
      return [...prev, { id, report }];
    });
    
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 6000);
  }, []);

  // Escuchar efecto de limpieza (desde la simulación del mapa)
  useEffect(() => {
    const handleCleaning = (e: Event) => {
      const { lat, lng } = (e as CustomEvent).detail;
      setReports(prev => {
        const found = prev.find(r => 
          Math.abs(r.latitude - lat) < 0.0001 && 
          Math.abs(r.longitude - lng) < 0.0001
        );
        if (found && found.status !== 'RESUELTO') {
          const updated = prev.map(r => {
            if (r.id === found.id) {
              return { ...r, status: 'RESUELTO', resolvedAt: new Date().toISOString() };
            }
            return r;
          });
          
          if (!apiOnline || !hasRemoteApi) {
            saveAllReports(updated);
            pushRemoteReports(updated).catch(() => {});
          }
          return updated;
        }
        return prev;
      });

      setTimeout(() => {
        if (apiOnline) {
          loadData();
        } else {
          setStats(getReportStats());
        }
      }, 100);
    };

    window.addEventListener('ecotuc:cleaning-effect', handleCleaning);
    return () => window.removeEventListener('ecotuc:cleaning-effect', handleCleaning);
  }, [apiOnline, loadData]);

  // Escuchar nuevos reportes (Sockets y Evento Local Offline)
  useEffect(() => {
    const handleLocalReport = (e: Event) => {
      const newRep = (e as CustomEvent).detail;
      addToast(newRep);
    };
    window.addEventListener('ecotuc:new-report', handleLocalReport);

    let socket: any = null;
    if (apiOnline && hasRemoteApi) {
      const socketUrl = backendUrl.replace('/api', '');
      socket = io(socketUrl, { transports: ['websocket'] });

      socket.on('connect', () => {
        console.log('Conectado al gateway de WebSockets de EcoTuc');
      });

      socket.on('newReport', (newRep: any) => {
        setReports(prev => {
          if (prev.some(r => r.id === newRep.id || String(r.id) === String(newRep.id))) return prev;
          return [newRep, ...prev];
        });

        loadData();
        addToast(newRep);
      });
    }

    return () => {
      window.removeEventListener('ecotuc:new-report', handleLocalReport);
      if (socket) {
        socket.disconnect();
      }
    };
  }, [apiOnline, backendUrl, addToast, loadData]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  // Manejar Login
  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const res = loginUser(loginEmail, loginPassword);
    if (!res.success) {
      setAuthError(res.error || 'Credenciales inválidas');
      return;
    }

    setUser(res.session);

    setTimeout(() => loadData(), 100);

    if (res.session?.role === 'CITIZEN') {
      setActiveTab('map'); 
      setCitizenView('new');
    }
  };

  // Manejar Registro
  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const res = registerUser({
      fullName: regFullName,
      email: regEmail,
      password: regPassword,
      phone: regPhone,
      address: regAddress,
      role: regRole,
    });

    if (!res.success) {
      setAuthError(res.error || 'Error al registrar el usuario');
      return;
    }

    setAuthSuccess('Usuario registrado con éxito. Iniciando sesión...');
    
    setTimeout(() => {
      setUser({
        id: res.user?.id,
        email: res.user?.email,
        fullName: res.user?.fullName,
        role: res.user?.role,
        phone: res.user?.phone,
        address: res.user?.address,
        avatarColor: res.user?.avatarColor,
      });
      loadData();
      
      setRegFullName('');
      setRegEmail('');
      setRegPassword('');
      setRegPhone('');
      setRegAddress('');
      setAuthSuccess(null);

      if (res.user?.role === 'CITIZEN') {
        setActiveTab('map'); 
        setCitizenView('new');
      }
    }, 1200);
  };

  // Cuentas demo preconfiguradas (100% ficticias para privacidad)
  const handlePreFill = (role: 'OPERATOR' | 'CITIZEN') => {
    setLoginRole(role);
    setLoginEmail(role === 'OPERATOR' ? 'operador.demo@ecotuc.local' : 'ciudadano.demo@ecotuc.local');
    setLoginPassword('password123');
    setAuthError(null);
  };

  const handleDeleteReport = async (reportId: string) => {
    if (!confirm('¿Estás seguro de que deseas eliminar tu reporte?')) return;

    if (apiOnline && hasRemoteApi) {
      try {
        const res = await fetch(`${backendUrl}/reports/${reportId}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          loadData();
        }
      } catch (e) {
        console.error('Error al eliminar reporte:', e);
      }
    } else {
      const updatedReports = reports.filter(r => r.id !== reportId);
      setReports(updatedReports);
      saveAllReports(updatedReports);
      setStats(getReportStats());
      deleteRemoteReport(reportId).catch(() => {});
    }
  };

  // Controladores de gestión de datos de demostración
  const handleLoadDemo = () => {
    if (!confirm('¿Deseas cargar el conjunto de incidencias de prueba para explorar el flujo en Tucumán?')) return;
    loadDemoData();
    loadData();
    setDemoMessage('Incidencias de demostración cargadas correctamente.');
    setTimeout(() => setDemoMessage(null), 4000);
  };

  const handleClearDemo = () => {
    if (!confirm('¿Deseas limpiar todos los registros de demostración? Se conservarán los reportes creados por usuarios.')) return;
    clearDemoData();
    loadData();
    setDemoMessage('Registros de demostración eliminados.');
    setTimeout(() => setDemoMessage(null), 4000);
  };

  const handleResetDB = () => {
    if (!confirm('¿Estás seguro de reiniciar la base de datos a un estado limpio sin reportes?')) return;
    resetDB(false);
    loadData();
    setDemoMessage('Base de datos reseteada a estado limpio.');
    setTimeout(() => setDemoMessage(null), 4000);
  };

  // Sincronización de borradores locales con el backend
  const handleSyncDrafts = async () => {
    if (!apiOnline || !hasRemoteApi) {
      alert('El servidor backend no está disponible en este momento. Los borradores siguen guardados localmente.');
      return;
    }

    const drafts = reports.filter(r => r.isDraft === true);
    if (drafts.length === 0) return;

    setIsSyncingDrafts(true);
    let successCount = 0;

    for (const draft of drafts) {
      try {
        const payload = {
          citizenId: user?.id || 'c7c5a81e-927b-4029-bb88-29470c634b33',
          category: draft.category as any,
          description: draft.description.replace('[BORRADOR OFFLINE] ', ''),
          latitude: draft.latitude,
          longitude: draft.longitude,
          imageUrl: draft.imageUrl || '/uploads/placeholder.jpg',
        };

        const res = await fetch(`${backendUrl}/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (res.ok) {
          successCount++;
          updateReport(draft.id, { isDraft: false });
        }
      } catch (err) {
        console.error('Error al sincronizar borrador:', err);
      }
    }

    loadData();
    setIsSyncingDrafts(false);
    alert(`Se sincronizaron con éxito ${successCount} reporte(s) con el servidor central.`);
  };

  // Buscar dirección con Nominatim
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [isGettingGPS, setIsGettingGPS] = useState(false);

  // Solicitar ubicación GPS explícitamente tras clic del usuario
  const handleGPSLocation = () => {
    if (!navigator.geolocation) {
      setLocationFeedback("La geolocalización no es compatible con este navegador.");
      return;
    }
    setIsGettingGPS(true);
    setLocationFeedback("📡 Obteniendo tu ubicación actual...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setCitCoords({ lat: latitude, lng: longitude });
        setLocationInput(`${latitude.toFixed(6)}, ${longitude.toFixed(6)}`);
        setLocationFeedback("✅ ¡Ubicación actual obtenida con éxito!");
        setIsLocationConfirmed(true);
        setIsGettingGPS(false);
      },
      (error) => {
        console.error(error);
        const messages: Record<number, string> = {
          1: "Permiso de ubicación denegado. Habilítalo en la configuración de tu navegador.",
          2: "No se pudo determinar la ubicación. Intenta de nuevo.",
          3: "La solicitud de ubicación tardó demasiado. Intenta de nuevo.",
        };
        setLocationFeedback(messages[error.code] || "No se pudo obtener la ubicación GPS.");
        setIsGettingGPS(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleSearchAddress = async () => {
    if (!locationInput.trim()) return;
    setIsSearchingAddress(true);
    setLocationFeedback("Buscando dirección en Tucumán...");
    try {
      const query = encodeURIComponent(`${locationInput}, Tucumán, Argentina`);
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${query}&limit=1`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          const lat = parseFloat(data[0].lat);
          const lng = parseFloat(data[0].lon);
          setCitCoords({ lat, lng });
          setLocationFeedback(`Dirección encontrada: ${data[0].display_name.split(',')[0]}`);
          setIsLocationConfirmed(true);
        } else {
          processLocationInput(locationInput);
        }
      } else {
        processLocationInput(locationInput);
      }
    } catch {
      processLocationInput(locationInput);
    } finally {
      setIsSearchingAddress(false);
    }
  };

  // Helper para convertir formato DMS a Decimal
  const parseDMS = (dmsStr: string): number | null => {
    const regex = /(\d+)\s*[°d]\s*(\d+)\s*['m]\s*(\d+(?:\.\d+)?)\s*["s]\s*([NSEWnsew])/i;
    const match = dmsStr.match(regex);
    if (!match) return null;

    const degrees = parseFloat(match[1]);
    const minutes = parseFloat(match[2]);
    const seconds = parseFloat(match[3]);
    const direction = match[4].toUpperCase();

    let decimal = degrees + minutes / 60 + seconds / 3600;
    if (direction === 'S' || direction === 'W') {
      decimal = -decimal;
    }
    return decimal;
  };

  // Procesador de coordenadas o enlaces de mapa
  const processLocationInput = (val: string) => {
    setLocationInput(val);
    if (!val.trim()) {
      setLocationFeedback('');
      return;
    }

    // 1. Formato DMS
    const dmsMatches = val.match(/(\d+\s*[°d]\s*\d+\s*['m]\s*\d+(?:\.\d+)?\s*["s]\s*[NSns])\s*[, \t]?\s*(\d+\s*[°d]\s*\d+\s*['m]\s*\d+(?:\.\d+)?\s*["s]\s*[EWew])/i);
    if (dmsMatches) {
      const latDec = parseDMS(dmsMatches[1]);
      const lngDec = parseDMS(dmsMatches[2]);
      if (latDec !== null && lngDec !== null) {
        setCitCoords({ lat: latDec, lng: lngDec });
        setLocationFeedback('Coordenadas DMS reconocidas y convertidas.');
        setIsLocationConfirmed(true);
        return;
      }
    }

    // 2. Coordenadas dentro de URL de Maps
    const urlCoordsRegex = /(?:place\/|query=|q=|@)(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/;
    const matchUrl = val.match(urlCoordsRegex);
    if (matchUrl) {
      const lat = parseFloat(matchUrl[1]);
      const lng = parseFloat(matchUrl[2]);
      setCitCoords({ lat, lng });
      setLocationFeedback('Enlace de Google Maps procesado con éxito.');
      setIsLocationConfirmed(true);
      return;
    }

    // 3. Coordenadas decimales simples
    const coordsRegex = /(-?\d+\.\d{3,})\s*[, \t]\s*(-?\d+\.\d{3,})/;
    const matchCoords = val.match(coordsRegex);
    if (matchCoords) {
      const lat = parseFloat(matchCoords[1]);
      const lng = parseFloat(matchCoords[2]);
      
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        setCitCoords({ lat, lng });
        setLocationFeedback('Coordenadas decimales detectadas.');
        setIsLocationConfirmed(true);
        return;
      }
    }

    // Si es texto de calle, orientar a pulsar Buscar
    setLocationFeedback('Presiona Enter o el botón de búsqueda para ubicar la dirección en el mapa.');
  };

  // Validación de formulario ciudadano
  const isFormValid = Boolean(
    customPhoto && 
    citDesc.trim().length >= 10 && 
    citCategory &&
    citCoords.lat &&
    citCoords.lng
  );

  // Crear reporte desde Ciudadano Web
  const handleCitizenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;
    setIsSubmittingReport(true);

    const priority = citCategory === 'PELIGROSO' ? 'CRITICA' 
      : citCategory === 'BASURAL' ? 'ALTA' 
      : citCategory === 'ALCANTARILLA' ? 'ALTA' 
      : 'MEDIA';
    
    const score = citCategory === 'PELIGROSO' ? 92 
      : citCategory === 'BASURAL' ? 80 
      : citCategory === 'ALCANTARILLA' ? 75 
      : 50;

    let reportPhotoUrl = customPhoto as string;

    const reportData = {
      category: citCategory,
      description: citDesc.trim(),
      imageUrl: reportPhotoUrl,
      latitude: citCoords.lat,
      longitude: citCoords.lng,
      priority,
      priorityScore: score,
      status: 'PENDIENTE',
      crewId: null,
      observations: null,
      citizenEmail: user?.email || 'ciudadano.demo@ecotuc.local',
      citizenName: user?.fullName || 'Ciudadano Tucumán',
      upvotes: 0,
      supportedBy: [],
      isDraft: false,
    };

    if (apiOnline && hasRemoteApi) {
      try {
        if (customFile) {
          const formData = new FormData();
          formData.append('image', customFile);
          
          const uploadRes = await fetch(`${backendUrl}/reports/upload`, {
            method: 'POST',
            body: formData
          });
          
          if (uploadRes.ok) {
            const uploadData = await uploadRes.json();
            reportPhotoUrl = uploadData.imageUrl;
          }
        }

        const payload = {
          citizenId: user?.id || 'c7c5a81e-927b-4029-bb88-29470c634b33',
          category: citCategory as any,
          description: citDesc.trim(),
          latitude: citCoords.lat,
          longitude: citCoords.lng,
          imageUrl: reportPhotoUrl
        };

        const res = await fetch(`${backendUrl}/reports`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (res.ok) {
          const createdApiReport = await res.json();
          setSubmittedReport(createdApiReport);
          setCitDesc('');
          setCustomPhoto(null);
          setCustomFile(null);
          setLocationInput('');
          setLocationFeedback('');
          loadData();
        } else {
          throw new Error('La respuesta de la API no fue exitosa');
        }
      } catch (err) {
        console.warn('Fallo al guardar en API, guardando en local storage:', err);
        const newReport = addReport(reportData);
        setReports(getAllReports());
        setStats(getReportStats());
        const event = new CustomEvent('ecotuc:new-report', { detail: newReport });
        window.dispatchEvent(event);

        setSubmittedReport(newReport);
        setCitDesc('');
        setCustomPhoto(null);
        setCustomFile(null);
        setLocationInput('');
        setLocationFeedback('');
      } finally {
        setIsSubmittingReport(false);
      }
    } else {
      // Guardar en almacenamiento local
      setTimeout(() => {
        const newReport = addReport(reportData);
        const updatedReports = getAllReports();
        const updatedStats = getReportStats();

        setReports(updatedReports);
        setStats(updatedStats);
        pushRemoteReports(updatedReports).catch(() => {});

        const event = new CustomEvent('ecotuc:new-report', { detail: newReport });
        window.dispatchEvent(event);

        setSubmittedReport(newReport);
        setCitDesc('');
        setCustomPhoto(null);
        setCustomFile(null);
        setLocationInput('');
        setLocationFeedback('');
        setIsSubmittingReport(false);
        toast({ type: 'success', title: '¡Reporte Registrado!', description: 'La incidencia se guardó correctamente.' });
      }, 500);
    }
  };

  // Crear reporte offline de manera manual (modo borrador)
  const handleOfflineSubmit = () => {
    if (!isFormValid) {
      alert("Completa todos los campos obligatorios: Fotografía, Ubicación y Descripción (mín. 10 caracteres).");
      return;
    }
    setIsSubmittingReport(true);

    const priority = citCategory === 'PELIGROSO' ? 'CRITICA' 
      : citCategory === 'BASURAL' ? 'ALTA' 
      : citCategory === 'ALCANTARILLA' ? 'ALTA' 
      : 'MEDIA';
    
    const score = citCategory === 'PELIGROSO' ? 92 
      : citCategory === 'BASURAL' ? 80 
      : citCategory === 'ALCANTARILLA' ? 75 
      : 50;

    const reportData = {
      category: citCategory,
      description: `[BORRADOR OFFLINE] ${citDesc.trim()}`,
      imageUrl: customPhoto as string,
      latitude: citCoords.lat,
      longitude: citCoords.lng,
      priority,
      priorityScore: score,
      status: 'PENDIENTE',
      crewId: null,
      observations: 'Reporte registrado en modo borrador offline.',
      citizenEmail: user?.email || 'ciudadano.demo@ecotuc.local',
      citizenName: user?.fullName || 'Ciudadano Tucumán',
      upvotes: 0,
      supportedBy: [],
      isDraft: true,
    };

    setTimeout(() => {
      const newReport = addReport(reportData);
      const updatedReports = getAllReports();
      const updatedStats = getReportStats();

      setReports(updatedReports);
      setStats(updatedStats);
      pushRemoteReports(updatedReports).catch(() => {});

      const event = new CustomEvent('ecotuc:new-report', { detail: newReport });
      window.dispatchEvent(event);

      setSubmittedReport(newReport);
      setCitDesc('');
      setCustomPhoto(null);
      setCustomFile(null);
      setLocationInput('');
      setLocationFeedback('');
      setIsSubmittingReport(false);
      toast({ type: 'info', title: 'Borrador Guardado', description: 'Se almacenó en tu dispositivo para sincronizar cuando haya conexión.' });
    }, 500);
  };

  // Calcular reportes del ciudadano actual
  const myReports = useMemo(() => {
    if (!user?.email) return [];
    return reports.filter(r => r.citizenEmail?.toLowerCase() === user.email.toLowerCase());
  }, [reports, user?.email]);

  const draftReports = useMemo(() => {
    return myReports.filter(r => r.isDraft === true);
  }, [myReports]);

  // Helper para badge de estado
  const statusBadge = (status: string) => {
    const styles: Record<string, string> = {
      'PENDIENTE': 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      'EN_REVISION': 'bg-blue-500/10 text-blue-400 border-blue-500/20',
      'ASIGNADO': 'bg-purple-500/10 text-purple-400 border-purple-500/20',
      'EN_PROCESO': 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
      'RESUELTO': 'bg-emerald-500/10 text-emerald-600 dark:text-[#4ADE80] border-emerald-500/20 dark:border-[#4ADE80]/40',
      'RECHAZADO': 'bg-red-500/10 text-red-400 border-red-500/20',
    };
    return styles[status] || 'bg-gray-500/10 text-gray-400 border-gray-500/20';
  };

  // VISTA 1: LOGIN Y REGISTRO (Página de Inicio sin autenticar)
  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-background flex flex-col items-center justify-center p-6 font-sans relative overflow-hidden">
        {/* Luces de fondo decorativas suaves */}
        <div className="absolute top-1/4 left-1/4 h-[320px] w-[320px] bg-[#5cb836]/15 rounded-full blur-[110px] pointer-events-none"></div>
        <div className="absolute bottom-1/4 right-1/4 h-[320px] w-[320px] bg-[#154726]/15 rounded-full blur-[110px] pointer-events-none"></div>

        <div className="max-w-md w-full bg-white dark:bg-[#121826] p-8 rounded-3xl border-2 border-gray-200 dark:border-white/10 shadow-2xl flex flex-col gap-6 relative z-10 transition-all duration-300">
          {/* Logo y Título */}
          <div className="text-center flex flex-col items-center gap-2">
            <div className="relative w-16 h-16 rounded-2xl overflow-hidden border border-gray-200 dark:border-white/10 shadow-md flex items-center justify-center mb-1 bg-white p-1">
              <img src="/logo.png" alt="EcoTuc Logo" className="object-contain w-full h-full" />
            </div>
            <h2 className="text-2xl font-black tracking-tight text-black dark:text-white">EcoTuc</h2>
            <p className="text-xs text-black dark:text-gray-300 font-bold">Gestión Inteligente de Microbasurales en Tucumán</p>
          </div>

          {/* Mensajes de Feedback */}
          {authError && (
            <div className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/30 text-red-700 dark:text-red-400 p-3.5 rounded-xl text-xs flex items-start gap-2 animate-pulse font-bold">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{authError}</span>
            </div>
          )}
          {authSuccess && (
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-400 p-3.5 rounded-xl text-xs flex items-start gap-2 font-bold">
              <CheckCircle className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{authSuccess}</span>
            </div>
          )}

          {authMode === 'login' ? (
            /* --- FORMULARIO DE INICIAR SESIÓN --- */
            <form onSubmit={handleLoginSubmit} className="flex flex-col gap-4">
              {/* Roles */}
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-gray-100 dark:bg-black/30 rounded-2xl border border-gray-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setLoginRole('OPERATOR')}
                  className={`py-2 text-xs font-bold rounded-xl transition-all ${
                    loginRole === 'OPERATOR' 
                      ? 'bg-[#154726] text-white shadow-md' 
                      : 'text-black dark:text-gray-300 hover:text-[#154726]'
                  }`}
                >
                  Operador Municipal
                </button>
                <button
                  type="button"
                  onClick={() => setLoginRole('CITIZEN')}
                  className={`py-2 text-xs font-bold rounded-xl transition-all ${
                    loginRole === 'CITIZEN' 
                      ? 'bg-[#154726] text-white shadow-md' 
                      : 'text-black dark:text-gray-300 hover:text-[#154726]'
                  }`}
                >
                  Ciudadano
                </button>
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3.5 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836] focus-within:ring-2 focus-within:ring-[#5cb836]/30">
                  <Mail className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="email" 
                    required
                    placeholder="Correo Electrónico"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none flex-1"
                    aria-label="Correo electrónico para iniciar sesión"
                  />
                </div>
                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3.5 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836] focus-within:ring-2 focus-within:ring-[#5cb836]/30">
                  <Lock className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="password" 
                    required
                    placeholder="Contraseña"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none flex-1"
                    aria-label="Contraseña para iniciar sesión"
                  />
                </div>
              </div>

              <button 
                type="submit" 
                className="bg-[#154726] hover:bg-[#0e331a] text-white font-bold py-3.5 rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer mt-1"
              >
                Ingresar a la Plataforma
              </button>

              <div className="text-center mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                    setAuthSuccess(null);
                  }}
                  className="text-xs text-[#154726] dark:text-[#5cb836] font-bold hover:underline p-1"
                >
                  ¿No tienes una cuenta? Regístrate aquí
                </button>
              </div>
            </form>
          ) : (
            /* --- FORMULARIO DE REGISTRO DE NUEVO USUARIO --- */
            <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-4">
              <span className="text-xs text-black dark:text-gray-200 font-bold uppercase tracking-wider text-center">Registrar Nuevo Usuario</span>
              
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-gray-100 dark:bg-black/30 rounded-2xl border border-gray-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setRegRole('OPERATOR')}
                  className={`py-2 text-xs font-bold rounded-xl transition-all ${
                    regRole === 'OPERATOR' 
                      ? 'bg-[#154726] text-white shadow-md' 
                      : 'text-black dark:text-gray-300 hover:text-[#154726]'
                  }`}
                >
                  Operador Municipal
                </button>
                <button
                  type="button"
                  onClick={() => setRegRole('CITIZEN')}
                  className={`py-2 text-xs font-bold rounded-xl transition-all ${
                    regRole === 'CITIZEN' 
                      ? 'bg-[#154726] text-white shadow-md' 
                      : 'text-black dark:text-gray-300 hover:text-[#154726]'
                  }`}
                >
                  Ciudadano
                </button>
              </div>

              <div className="flex flex-col gap-3 max-h-[300px] overflow-y-auto pr-1">
                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836]">
                  <User className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="text" 
                    required
                    placeholder="Nombre Completo"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 focus:outline-none flex-1"
                    aria-label="Nombre completo"
                  />
                </div>

                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836]">
                  <Mail className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="email" 
                    required
                    placeholder="Correo Electrónico"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 focus:outline-none flex-1"
                    aria-label="Correo electrónico para registrarse"
                  />
                </div>

                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836]">
                  <Lock className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="password" 
                    required
                    minLength={6}
                    placeholder="Contraseña (mín. 6 caracteres)"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 focus:outline-none flex-1"
                    aria-label="Contraseña"
                  />
                </div>

                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836]">
                  <Phone className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="tel" 
                    required
                    placeholder="Teléfono de Contacto"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 focus:outline-none flex-1"
                    aria-label="Teléfono de contacto"
                  />
                </div>

                <div className="flex items-center gap-3 bg-gray-50 dark:bg-[#1a2234] p-3 rounded-xl border border-gray-300 dark:border-white/10 shadow-sm focus-within:border-[#5cb836]">
                  <Home className="h-5 w-5 text-[#154726] dark:text-[#5cb836] shrink-0" />
                  <input 
                    type="text" 
                    placeholder="Dirección o Barrio en Tucumán (Opcional)"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    className="bg-transparent text-sm text-black dark:text-white font-bold placeholder-gray-500 focus:outline-none flex-1"
                    aria-label="Dirección o barrio"
                  />
                </div>
              </div>

              <button 
                type="submit" 
                className="bg-[#154726] hover:bg-[#0e331a] text-white font-bold py-3.5 rounded-xl text-sm transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer mt-1"
              >
                Completar Registro y Entrar
              </button>

              <div className="text-center mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                    setAuthSuccess(null);
                  }}
                  className="text-xs text-[#154726] dark:text-[#5cb836] font-bold hover:underline p-1"
                >
                  ¿Ya tienes cuenta? Inicia sesión aquí
                </button>
              </div>
            </form>
          )}

          {/* Botones de Prellenado con Cuentas Demo */}
          {authMode === 'login' && (
            <div className="border-t border-gray-200 dark:border-white/10 pt-4 flex flex-col gap-2.5">
              <span className="text-xs text-black dark:text-gray-300 font-bold uppercase tracking-wider text-center">
                Acceso rápido con cuentas demo:
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button 
                  type="button"
                  onClick={() => handlePreFill('OPERATOR')}
                  className="bg-gray-100 hover:bg-gray-200 dark:bg-cardLight dark:hover:bg-gray-800 text-xs text-black dark:text-white font-bold py-2.5 px-3 rounded-xl border border-gray-300 dark:border-white/10 transition-all shadow-sm cursor-pointer"
                  aria-label="Iniciar sesión con cuenta de operador demo"
                >
                  🔑 Operador (Demo)
                </button>
                <button 
                  type="button"
                  onClick={() => handlePreFill('CITIZEN')}
                  className="bg-gray-100 hover:bg-gray-200 dark:bg-cardLight dark:hover:bg-gray-800 text-xs text-black dark:text-white font-bold py-2.5 px-3 rounded-xl border border-gray-300 dark:border-white/10 transition-all shadow-sm cursor-pointer"
                  aria-label="Iniciar sesión con cuenta de ciudadano demo"
                >
                  🔑 Ciudadano (Demo)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // VISTA 2: CITIZEN PORTAL (Si el rol logueado es ciudadano)
  if (user.role === 'CITIZEN') {
    return (
      <div className="min-h-screen bg-background text-black dark:text-gray-100 flex flex-col font-sans relative overflow-hidden">
        {/* Luces de fondo animadas */}
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-primary/5 rounded-full blur-[120px] pointer-events-none animate-float-1"></div>
        <div className="absolute bottom-[20%] right-[-5%] w-[450px] h-[450px] bg-accent-purple/5 rounded-full blur-[100px] pointer-events-none animate-float-2"></div>
        
        {/* Navbar Ciudadano */}
        <header className="w-full glass-panel sticky top-0 z-40 border-b border-gray-200 dark:border-white/5 py-4 px-6 md:px-12 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="relative w-11 h-11 rounded-xl overflow-hidden border border-gray-200 dark:border-white/10 shadow-lg glow-green flex items-center justify-center bg-gray-100 dark:bg-black/20">
              <img src="/logo.png" alt="EcoTuc Logo" className="object-cover w-full h-full" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-black dark:text-white">EcoTuc Ciudadano</h1>
              <p className="text-xs text-gray-700 dark:text-gray-400 font-bold">Portal Web de Reporte y Seguimiento</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Indicador de persistencia */}
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] bg-slate-100 dark:bg-slate-800/90 px-3.5 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 shadow-sm">
              <Database className="h-3.5 w-3.5 text-primary dark:text-[#4ADE80]" />
              <span className="font-bold text-[#1E293B] dark:text-slate-200">
                {hasRemoteApi && apiOnline
                  ? 'Servidor Central'
                  : apiOnline
                  ? 'Sincronizado en la Nube'
                  : 'Almacenamiento Local (Navegador)'}
              </span>
            </div>

            <span className="text-xs text-gray-900 dark:text-gray-200 font-bold">{user.fullName}</span>
            <button 
              onClick={() => setUser(null)}
              className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1.5 text-xs bg-red-500/10 hover:bg-red-500/20 py-1.5 px-3 rounded-lg border border-red-500/20 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none cursor-pointer"
              aria-label="Cerrar sesión"
            >
              <LogOut className="h-3.5 w-3.5" /> Salir
            </button>
          </div>
        </header>

        {/* Tabs: Nuevo Reporte / Mis Reportes */}
        <div className="px-6 md:px-12 pt-4">
          <div className="flex bg-gray-200/90 dark:bg-slate-900/90 p-1.5 rounded-xl border border-gray-300 dark:border-slate-700 self-start gap-1 w-fit">
            <button 
              onClick={() => setCitizenView('new')}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
                citizenView === 'new' 
                  ? 'bg-primary text-white shadow-md shadow-primary/20' 
                  : 'text-[#1E293B] dark:text-slate-200 hover:text-black dark:hover:text-white hover:bg-gray-300/60 dark:hover:bg-slate-800'
              }`}
            >
              <PlusCircle className="h-4 w-4" />
              Nuevo Reporte
            </button>
            <button 
              onClick={() => { setCitizenView('my_reports'); loadData(); }}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
                citizenView === 'my_reports' 
                  ? 'bg-primary text-white shadow-md shadow-primary/20' 
                  : 'text-[#1E293B] dark:text-slate-200 hover:text-black dark:hover:text-white hover:bg-gray-300/60 dark:hover:bg-slate-800'
              }`}
            >
              <Eye className="h-4 w-4" />
              Mis Reportes ({myReports.length})
            </button>
          </div>
        </div>

        {/* MODAL / TARJETA DE CONFIRMACIÓN CLARA DEL REPORTE CREADO */}
        {submittedReport && (
          <div className="mx-6 md:mx-12 mt-4 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-400 dark:border-emerald-500/40 p-5 rounded-2xl flex flex-col gap-3 shadow-lg dark:shadow-2xl animate-in fade-in slide-in-from-top-3 duration-300">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 rounded-xl">
                  <CheckCircle className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">¡Incidencia Reportada con Éxito!</h3>
                  <p className="text-xs text-gray-700 dark:text-gray-300 mt-0.5">
                    {submittedReport.isDraft 
                      ? 'El reporte fue guardado como borrador local en este dispositivo.' 
                      : 'El reporte fue ingresado correctamente y ya está disponible para el equipo operativo municipal.'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setSubmittedReport(null)}
                className="text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white text-xs p-1"
                aria-label="Cerrar confirmación"
              >
                ✕
              </button>
            </div>

            <div className="bg-white/80 dark:bg-black/30 p-3.5 rounded-xl border border-gray-200 dark:border-white/5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-[10px] text-gray-600 dark:text-gray-400 uppercase font-bold block">Categoría</span>
                <span className="text-black dark:text-white font-bold">{submittedReport.category}</span>
              </div>
              <div>
                <span className="text-[10px] text-gray-600 dark:text-gray-400 uppercase font-bold block">Prioridad Calculada</span>
                <span className="text-primary font-bold">{submittedReport.priority} ({submittedReport.priorityScore.toFixed(0)} pts)</span>
              </div>
              <div>
                <span className="text-[10px] text-gray-600 dark:text-gray-400 uppercase font-bold block">Ubicación</span>
                <span className="text-black dark:text-white font-mono font-bold">{submittedReport.latitude.toFixed(5)}, {submittedReport.longitude.toFixed(5)}</span>
              </div>
              <div>
                <span className="text-[10px] text-gray-600 dark:text-gray-400 uppercase font-bold block">Estado</span>
                <span className="text-amber-600 dark:text-amber-400 font-bold">{submittedReport.status}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                onClick={() => { setCitizenView('my_reports'); setSubmittedReport(null); loadData(); }}
                className="bg-primary hover:bg-primary-dark text-white text-xs font-bold py-2 px-4 rounded-xl flex items-center gap-2 shadow-md transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              >
                Consultar en "Mis reportes" <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setSubmittedReport(null)}
                className="bg-gray-200 dark:bg-cardLight hover:bg-gray-300 dark:hover:bg-gray-800 text-black dark:text-gray-300 text-xs py-2 px-4 rounded-xl border border-gray-300 dark:border-white/5 transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              >
                Crear otro reporte
              </button>
            </div>
          </div>
        )}

        {/* Contenido basado en la vista seleccionada */}
        <div key={citizenView} className="flex-1 flex flex-col animate-in fade-in-50 slide-in-from-bottom-3 duration-300 ease-out">
          {citizenView === 'new' ? (
            /* ===== FORMULARIO DE NUEVO REPORTE ===== */
            <main className="flex-1 p-6 md:px-12 grid grid-cols-1 lg:grid-cols-2 gap-8 pb-12">
            
            {/* Formulario de Reporte Web */}
            <div className="glass-card p-6 md:p-8 rounded-2xl flex flex-col gap-6">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <PlusCircle className="h-5 w-5 text-primary" />
                  Registrar Reporte de Basura
                </h3>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 font-bold">Completa los campos obligatorios e indica el punto en el mapa de Tucumán.</p>
              </div>

              {/* Guía explicativa de ubicación */}
              <div className="bg-emerald-50/60 dark:bg-cardLight/40 p-3.5 rounded-xl border border-emerald-200 dark:border-white/5 text-xs flex flex-col gap-1 text-gray-800 dark:text-gray-300">
                <span className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Info className="h-4 w-4 text-primary flex-shrink-0" />
                  ¿Cómo se determina la ubicación del reporte?
                </span>
                <p className="text-[11px] leading-relaxed text-gray-700 dark:text-gray-400 font-semibold">
                  Haz clic directo sobre el mapa de la derecha o arrastra el marcador verde hasta el lugar exacto. También puedes escribir una calle y pulsar "Buscar", o usar el botón GPS. Verifica que las coordenadas mostradas coincidan con el foco antes de enviar.
                </p>
              </div>

              <form onSubmit={handleCitizenSubmit} className="flex flex-col gap-4">
                {/* 1. Fotografía (Obligatoria) */}
                <div className="flex flex-col gap-2">
                  <label className="text-xs text-gray-800 dark:text-gray-300 font-bold uppercase flex items-center justify-between">
                    <span>Fotografía del Incidente <span className="text-primary">*</span>:</span>
                    {!customPhoto && <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">Obligatorio</span>}
                  </label>
                  
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <label className="flex-1 flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 dark:bg-[#1e293b] dark:hover:bg-[#334155] text-xs text-[#0F172A] dark:text-white p-3.5 rounded-xl border-2 border-dashed border-gray-300 dark:border-emerald-500/60 hover:border-primary dark:hover:border-[#4ADE80] cursor-pointer transition-all focus-within:ring-2 focus-within:ring-primary shadow-sm">
                        <Camera className="h-5 w-5 text-[#0F172A] dark:text-[#4ADE80] flex-shrink-0" />
                        <span className="font-bold text-[#0F172A] dark:text-white">{customPhoto ? '📷 Cambiar foto seleccionada' : '📷 Subir foto desde dispositivo'}</span>
                        <input 
                          type="file" 
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setCustomFile(file);
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                setCustomPhoto(reader.result as string);
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                      </label>
                      {customPhoto && (
                        <button
                          type="button"
                          onClick={() => {
                            setCustomPhoto(null);
                            setCustomFile(null);
                          }}
                          className="bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 p-3.5 rounded-xl border border-red-500/20 text-xs font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
                        >
                          Eliminar
                        </button>
                      )}
                    </div>

                    {customPhoto && (
                      <div className="h-36 w-full rounded-xl overflow-hidden border-2 border-primary/40 relative shadow-md">
                        <img src={customPhoto} alt="Vista previa de foco de basura" className="object-cover w-full h-full" />
                        <div className="absolute top-2 left-2 bg-primary text-[10px] text-white px-2.5 py-1 rounded-full font-bold uppercase shadow">
                          Foto cargada correctamente
                        </div>
                      </div>
                    )}

                    {/* Escaneo y Clasificación Inteligente de Residuos por IA */}
                    {customPhoto && (
                      <AIWasteScanner
                        photoUrl={customPhoto}
                        currentCategory={citCategory}
                        currentDescription={citDesc}
                        onApplyCategory={(category) => setCitCategory(category)}
                        onApplyDescription={(description) => setCitDesc(description)}
                        onRetakePhoto={() => {
                          setCustomPhoto(null);
                          setCustomFile(null);
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* 2. Categoría (Obligatoria) */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="cit-category" className="text-xs text-gray-800 dark:text-gray-300 font-bold">
                    Categoría de Incidencia <span className="text-primary">*</span>:
                  </label>
                  <select
                    id="cit-category"
                    value={citCategory}
                    onChange={(e) => setCitCategory(e.target.value)}
                    className="bg-gray-50 dark:bg-cardLight text-xs text-black dark:text-white font-bold p-3 rounded-xl border border-gray-300 dark:border-white/10 focus-visible:ring-2 focus-visible:ring-primary focus:outline-none shadow-sm"
                  >
                    <option value="BASURAL">Basural Masivo</option>
                    <option value="ALCANTARILLA">Alcantarilla Tapada</option>
                    <option value="ESCOMBROS">Escombros</option>
                    <option value="PELIGROSO">Residuos Peligrosos</option>
                    <option value="OTROS">Otros</option>
                  </select>
                </div>

                {/* 3. BOTÓN RÁPIDO DE UBICACIÓN ACTUAL */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs text-gray-800 dark:text-gray-300 font-bold uppercase">
                    Ubicación Rápida:
                  </label>
                  <button
                    type="button"
                    onClick={handleGPSLocation}
                    disabled={isGettingGPS}
                    className={`w-full flex items-center justify-center gap-3 py-4 px-5 rounded-xl border-2 text-sm font-bold transition-all duration-300 cursor-pointer focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none shadow-md ${
                      isGettingGPS
                        ? 'bg-primary/20 border-primary/40 text-primary animate-pulse cursor-wait'
                        : isLocationConfirmed && locationInput
                        ? 'bg-green-500/10 border-green-500/40 text-green-600 dark:text-green-400 hover:bg-green-500/20'
                        : 'bg-gradient-to-r from-primary/10 to-emerald-500/10 border-primary/30 text-primary hover:from-primary/20 hover:to-emerald-500/20 hover:border-primary/50 hover:shadow-lg hover:shadow-primary/10'
                    }`}
                  >
                    {isGettingGPS ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span>Obteniendo ubicación...</span>
                      </>
                    ) : isLocationConfirmed && locationInput ? (
                      <>
                        <CheckCircle className="h-5 w-5" />
                        <span>Ubicación obtenida — Toca para actualizar</span>
                      </>
                    ) : (
                      <>
                        <Navigation className="h-5 w-5" />
                        <span>📍 Usar mi ubicación actual</span>
                      </>
                    )}
                  </button>
                  {isLocationConfirmed && locationInput && (
                    <p className="text-[10px] text-green-600 dark:text-green-400 font-bold flex items-center gap-1">
                      <MapPin className="h-3 w-3" /> Coordenadas: {citCoords.lat.toFixed(6)}, {citCoords.lng.toFixed(6)}
                    </p>
                  )}
                </div>

                {/* 4. Input de Dirección / Coordenadas / Maps Link */}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="cit-location-input" className="text-xs text-gray-800 dark:text-gray-300 font-bold">
                    Dirección de Tucumán o Coordenadas de Maps:
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input 
                        id="cit-location-input"
                        type="text"
                        placeholder="Ej: Av. Mate de Luna 2000, o coordenadas..."
                        value={locationInput}
                        onChange={(e) => processLocationInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSearchAddress();
                          }
                        }}
                        className="bg-gray-50 dark:bg-cardLight text-xs text-black dark:text-white font-bold p-3.5 pr-10 rounded-xl border border-gray-300 dark:border-white/10 focus-visible:ring-2 focus-visible:ring-primary focus:outline-none w-full shadow-sm"
                      />
                      {locationFeedback && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center text-primary" title={locationFeedback}>
                          <Check className="h-4 w-4 bg-primary/20 p-0.5 rounded-full" />
                        </div>
                      )}
                    </div>
                    
                    {/* Botón de GPS Real */}
                    <button
                      type="button"
                      onClick={handleGPSLocation}
                      title="Usar mi ubicación GPS actual"
                      aria-label="Obtener coordenadas de mi ubicación GPS"
                      className="bg-primary/10 hover:bg-primary/20 text-primary p-3 rounded-xl border border-primary/30 transition-all flex items-center justify-center focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none cursor-pointer"
                    >
                      <MapPin className="h-5 w-5" />
                    </button>

                    {/* Botón de buscar dirección con Nominatim */}
                    <button
                      type="button"
                      onClick={handleSearchAddress}
                      disabled={isSearchingAddress}
                      title="Buscar dirección en el mapa"
                      aria-label="Buscar dirección ingresada en el mapa"
                      className="bg-primary/10 hover:bg-primary/20 text-primary p-3 rounded-xl border border-primary/30 transition-all flex items-center justify-center focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none cursor-pointer"
                    >
                      {isSearchingAddress ? (
                        <RefreshCw className="h-5 w-5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-5 w-5" />
                      )}
                    </button>
                  </div>
                  {locationFeedback ? (
                    <p className="text-[10px] text-primary flex items-center gap-1 mt-0.5 font-bold">
                      <Info className="h-3 w-3" /> {locationFeedback}
                    </p>
                  ) : (
                    <p className="text-[10px] text-gray-600 dark:text-gray-400 font-bold">Escribe una dirección y pulsa buscar, o haz clic en el mapa derecho.</p>
                  )}
                </div>

                {/* 4. Descripción (Obligatoria, mín 10 caracteres) */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between items-center text-xs">
                    <label htmlFor="cit-description" className="text-gray-800 dark:text-gray-300 font-bold">
                      Descripción del Problema <span className="text-primary">*</span>:
                    </label>
                    <span className={`text-[10px] font-bold ${citDesc.trim().length >= 10 ? 'text-primary' : 'text-gray-500 dark:text-gray-400'}`}>
                      {citDesc.trim().length}/10 caracteres mín.
                    </span>
                  </div>
                  <textarea
                    id="cit-description"
                    value={citDesc}
                    onChange={(e) => setCitDesc(e.target.value)}
                    rows={3}
                    placeholder="Describe el estado de acumulación, presencia de plásticos, roedores o peligro..."
                    className="bg-gray-50 dark:bg-cardLight text-xs text-black dark:text-white font-bold p-3 rounded-xl border border-gray-300 dark:border-white/10 focus-visible:ring-2 focus-visible:ring-primary focus:outline-none resize-none shadow-sm"
                  />
                  {citDesc.length > 0 && citDesc.trim().length < 10 && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">Por favor escribe al menos 10 caracteres para que los operadores puedan identificar la situación.</span>
                  )}
                </div>

                {/* 5. Coordenadas y Confirmación de Ubicación */}
                <div className="bg-gray-100 dark:bg-black/30 p-4 rounded-xl border border-gray-300 dark:border-white/5 flex flex-wrap justify-between items-center gap-3 text-xs shadow-sm">
                  <div>
                    <span className="text-gray-700 dark:text-gray-400 block text-[10px] uppercase font-bold">Ubicación del Marcador en Mapa:</span>
                    <span className="text-black dark:text-white font-mono font-bold mt-1 block">
                      {citCoords.lat.toFixed(6)}, {citCoords.lng.toFixed(6)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsLocationConfirmed(true)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary flex items-center gap-1.5 cursor-pointer ${
                      isLocationConfirmed 
                        ? 'bg-primary/20 text-primary border border-primary/30' 
                        : 'bg-primary text-white shadow-md'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {isLocationConfirmed ? 'Ubicación Confirmada' : 'Confirmar Coordenadas'}
                  </button>
                </div>

                {/* Botones de Envío */}
                <div className="flex flex-col sm:flex-row gap-3 mt-2">
                  <button
                    type="submit"
                    disabled={!isFormValid || isSubmittingReport}
                    className={`flex-1 py-3.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 shadow-lg focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
                      !isFormValid || isSubmittingReport
                        ? 'bg-gray-300 dark:bg-gray-800 text-gray-500 cursor-not-allowed border border-gray-300 dark:border-white/5'
                        : 'bg-primary hover:bg-primary-dark text-white shadow-primary/20 cursor-pointer'
                    }`}
                  >
                    <Send className="h-4 w-4" />
                    {isSubmittingReport ? 'Enviando Reporte...' : 'Enviar Reporte (Online)'}
                  </button>
                  <button
                    type="button"
                    onClick={handleOfflineSubmit}
                    disabled={!isFormValid || isSubmittingReport}
                    className={`flex-1 py-3.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 shadow-sm border focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
                      !isFormValid || isSubmittingReport
                        ? 'bg-gray-200 dark:bg-gray-900 text-gray-400 dark:text-gray-600 border-gray-300 dark:border-white/5 cursor-not-allowed'
                        : 'bg-gray-100 hover:bg-gray-200 dark:bg-cardLight dark:hover:bg-gray-800 text-black dark:text-white border-gray-300 dark:border-white/10 cursor-pointer'
                    }`}
                  >
                    <Database className="h-4 w-4 text-primary" />
                    Guardar Borrador Offline
                  </button>
                </div>

                {/* Mensaje de validación si faltan campos */}
                {!isFormValid && (
                  <p className="text-[11px] text-gray-700 dark:text-gray-400 mt-1 font-bold">
                    Para habilitar el envío: {!customPhoto && '• Adjunta una foto. '}{citDesc.trim().length < 10 && '• Completa la descripción (mín. 10 carac.). '}
                  </p>
                )}
              </form>
            </div>

            {/* Selector de Mapa para Citizen */}
            <div className="flex flex-col gap-4">
              <div className="glass-card p-4 rounded-2xl flex items-center justify-between text-xs">
                <span className="text-gray-900 dark:text-gray-200 font-bold flex items-center gap-2">
                  <MapPin className="h-4.5 w-4.5 text-primary" />
                  Haz clic o arrastra el marcador para ubicar el basural
                </span>
                <span className="text-gray-700 dark:text-gray-400 font-mono text-[11px] font-bold">
                  {citCoords.lat.toFixed(4)}, {citCoords.lng.toFixed(4)}
                </span>
              </div>

              <div className="rounded-2xl overflow-hidden border border-gray-300 dark:border-white/5 h-[480px] shadow-lg dark:shadow-2xl">
                <MapSelector 
                  coords={citCoords} 
                  isConfirmed={isLocationConfirmed}
                  onConfirm={() => setIsLocationConfirmed(true)}
                  onChange={(latlng) => {
                    setCitCoords({ lat: latlng.lat, lng: latlng.lng });
                    setLocationInput(`${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`);
                    setLocationFeedback('Punto seleccionado en el mapa interactivo.');
                    setIsLocationConfirmed(true);
                  }} 
                />
              </div>
            </div>
          </main>
        ) : (
          /* ===== MIS REPORTES / REPORTES DEL BARRIO ===== */
          <main className="flex-1 p-6 md:px-12 pb-12">
            <div className="glass-card p-6 md:p-8 rounded-2xl">
              {/* Notificación de Borradores Pendientes de Sincronización */}
              {draftReports.length > 0 && (
                <div className="mb-6 bg-amber-500/10 border border-amber-500/30 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
                  <div className="flex items-center gap-2.5">
                    <Database className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0" />
                    <div>
                      <strong className="text-gray-900 dark:text-white block font-bold">Tienes {draftReports.length} reporte(s) guardado(s) como borrador offline</strong>
                      <span className="text-[11px] text-amber-700 dark:text-amber-300 font-bold">
                        {apiOnline 
                          ? 'El servidor central está online. Puedes sincronizarlos ahora.' 
                          : 'Están guardados en tu navegador y se sincronizarán al conectar con el servidor.'}
                      </span>
                    </div>
                  </div>
                  {apiOnline && (
                    <button
                      onClick={handleSyncDrafts}
                      disabled={isSyncingDrafts}
                      className="bg-amber-500 hover:bg-amber-600 text-black font-bold px-4 py-2 rounded-xl text-xs shadow-md transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                      {isSyncingDrafts ? 'Sincronizando...' : 'Sincronizar ahora'}
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <ClipboardList className="h-5 w-5 text-primary" />
                    {citizenReportFilter === 'mine' ? 'Mis Reportes Enviados' : 'Incidencias del Barrio'}
                  </h3>
                  <p className="text-xs text-gray-700 dark:text-gray-300 mt-1 font-bold">
                    {citizenReportFilter === 'mine' 
                      ? 'Historial de incidencias reportadas con tu cuenta.' 
                      : 'Apoya los reportes de otros vecinos para alertar al municipio con mayor prioridad.'}
                  </p>
                </div>

                {/* Filtro: Mis Reportes vs Todos */}
                <div className="flex items-center gap-3">
                  <div className="flex bg-gray-200/90 dark:bg-slate-900/90 p-1 rounded-xl border border-gray-300 dark:border-slate-700 text-xs">
                    <button
                      onClick={() => setCitizenReportFilter('mine')}
                      className={`px-4 py-2 rounded-lg font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary ${
                        citizenReportFilter === 'mine' ? 'bg-primary text-white shadow-sm' : 'text-[#1E293B] dark:text-slate-200 hover:text-black dark:hover:text-white'
                      }`}
                    >
                      Mis Reportes ({myReports.length})
                    </button>
                    <button
                      onClick={() => setCitizenReportFilter('all')}
                      className={`px-4 py-2 rounded-lg font-bold transition-all focus-visible:ring-2 focus-visible:ring-primary ${
                        citizenReportFilter === 'all' ? 'bg-primary text-white shadow-sm' : 'text-[#1E293B] dark:text-slate-200 hover:text-black dark:hover:text-white'
                      }`}
                    >
                      Reportes del Barrio ({reports.length})
                    </button>
                  </div>

                  <button
                    onClick={loadData}
                    aria-label="Actualizar lista de reportes"
                    className="text-xs text-black dark:text-gray-300 hover:text-gray-700 dark:hover:text-white flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-cardLight px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-white/5 font-bold focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shadow-sm"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Actualizar
                  </button>
                </div>
              </div>

              {/* Lista Filtrada */}
              {((citizenReportFilter === 'mine' ? myReports : reports).length === 0) ? (
                <div className="text-center py-16 flex flex-col items-center gap-4">
                  <div className="p-4 rounded-2xl bg-gray-100 dark:bg-cardLight/50 border border-gray-300 dark:border-white/5">
                    <ClipboardList className="h-10 w-10 text-gray-500 dark:text-gray-400" />
                  </div>
                  <div>
                    <p className="text-sm text-gray-900 dark:text-gray-200 font-bold">No se encontraron reportes</p>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 font-bold">
                      {citizenReportFilter === 'mine' 
                        ? 'Crea tu primer reporte desde la pestaña "Nuevo Reporte".' 
                        : 'No hay reportes activos registrados por vecinos en este momento.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4">
                  {(citizenReportFilter === 'mine' ? myReports : reports).map((report) => {
                    const alreadySupported = report.supportedBy?.includes(user.email.toLowerCase());
                    const isOwnReport = report.citizenEmail?.toLowerCase() === user.email.toLowerCase();
                    const isDemo = report.isDemo || report.id.startsWith('demo_rep_') || report.description?.startsWith('[DEMO]');

                    return (
                      <div key={report.id} className="bg-gray-50 dark:bg-cardLight/50 border border-gray-300 dark:border-white/5 rounded-xl p-5 flex flex-col sm:flex-row gap-5 items-start hover:border-primary/40 transition-all shadow-sm">
                        {/* Imagen */}
                        <div className="w-24 h-20 rounded-lg overflow-hidden flex-shrink-0 bg-gray-200 dark:bg-black/30 border border-gray-300 dark:border-white/5 self-center sm:self-start">
                          <img src={getImageUrl(report.imageUrl)} alt={report.category} className="object-cover w-full h-full" />
                        </div>

                        {/* Info */}
                        <div className="flex-1 min-w-0 w-full">
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <span className="text-xs font-bold text-gray-900 dark:text-white uppercase">{report.category}</span>
                            {report.isDraft && (
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full uppercase bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                BORRADOR OFFLINE
                              </span>
                            )}
                            {isDemo && (
                              <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                                DEMO
                              </span>
                            )}
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase border ${statusBadge(report.status)}`}>
                              {report.status.replace('_', ' ')}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase border ${
                              report.priority === 'CRITICA' ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20' :
                              report.priority === 'ALTA' ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' :
                              'bg-gray-500/10 text-gray-700 dark:text-gray-300 border-gray-500/20'
                            }`}>
                              {report.priority}
                            </span>
                            
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 flex items-center gap-1">
                              <Flame className="h-3 w-3 fill-amber-500" />
                              {report.upvotes || 0} apoyos
                            </span>
                          </div>
                          <p className="text-xs text-gray-800 dark:text-gray-300 mb-2 font-bold">{report.description}</p>
                          <div className="flex items-center gap-4 text-[10px] text-gray-600 dark:text-gray-400 font-bold">
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-primary" />
                              {report.latitude.toFixed(4)}, {report.longitude.toFixed(4)}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3 text-gray-500 dark:text-gray-400" />
                              {new Date(report.createdAt).toLocaleString()}
                            </span>
                          </div>
                        </div>

                        {/* Botón de Votación / Apoyo Vecinal */}
                        {!isOwnReport && (
                          <button
                            onClick={() => {
                              supportReport(report.id, user.email);
                              pushRemoteReports(getAllReports()).catch(() => {});
                              loadData();
                            }}
                            disabled={alreadySupported}
                            className={`w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 border uppercase focus-visible:ring-2 focus-visible:ring-primary ${
                              alreadySupported 
                                ? 'bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20 cursor-default' 
                                : 'bg-primary hover:bg-primary-dark text-white border-primary/20 shadow-lg shadow-primary/10 cursor-pointer'
                            }`}
                          >
                            <Flame className={`h-4.5 w-4.5 ${alreadySupported ? 'fill-green-600 dark:fill-green-400' : ''}`} />
                            <span>{alreadySupported ? 'Apoyado' : 'Apoyar'}</span>
                          </button>
                        )}

                        {isOwnReport && (
                          <button
                            onClick={() => handleDeleteReport(report.id)}
                            className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 border border-red-500/20 bg-red-500/10 hover:bg-red-500 text-red-600 hover:text-white uppercase cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <Trash2 className="h-4.5 w-4.5" />
                            <span>Eliminar</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </main>
        )}
        </div>
      </div>
    );
  }

  // VISTA 3: OPERATOR DASHBOARD (Si es operador municipal)
  return (
    <div className="min-h-screen bg-background text-black dark:text-gray-100 flex flex-col font-sans relative overflow-hidden">
      {/* Luces de fondo animadas */}
      <div className="absolute top-[-10%] left-[-10%] w-[550px] h-[550px] bg-primary/4 rounded-full blur-[130px] pointer-events-none animate-float-1"></div>
      <div className="absolute bottom-[10%] right-[-5%] w-[500px] h-[500px] bg-accent-purple/4 rounded-full blur-[110px] pointer-events-none animate-float-2"></div>
      
      {/* Navbar Superior */}
      <header className="w-full glass-panel sticky top-0 z-40 border-b border-gray-200 dark:border-white/5 py-4 px-6 md:px-12 flex flex-wrap justify-between items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="relative w-11 h-11 rounded-xl overflow-hidden border border-gray-200 dark:border-white/10 shadow-lg glow-green flex items-center justify-center bg-gray-100 dark:bg-black/20">
            <img src="/logo.png" alt="EcoTuc Logo" className="object-cover w-full h-full" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-black dark:text-white flex items-center gap-2">
              EcoTuc 
              <span className="text-xs font-bold text-primary px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20">
                Municipal v1.0
              </span>
            </h1>
            <p className="text-xs text-gray-700 dark:text-gray-300 font-bold">Plataforma Inteligente de Gestión Ambiental - Tucumán</p>
          </div>
        </div>

        {/* Estado del Servidor Backend y Herramientas Demo */}
        <div className="flex flex-wrap items-center gap-3 md:gap-6">
          {/* Indicador transparente de Persistencia */}
          <div className="flex items-center gap-1.5 text-xs bg-slate-100 dark:bg-slate-800/90 px-3.5 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 shadow-sm" title={apiOnline ? 'Conectado a PostgreSQL' : 'Persistencia local en este navegador'}>
            <span className={`h-2 w-2 rounded-full ${apiOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`}></span>
            <span className="text-[#1E293B] dark:text-slate-200 text-[11px] font-bold">
              {hasRemoteApi && apiOnline
                ? 'Servidor Central (PostgreSQL)'
                : apiOnline
                ? 'Sincronizado en la Nube (Multi-dispositivo)'
                : 'Modo Local (Navegador)'}
            </span>
          </div>

          {/* Menú Desplegable Profesional de Herramientas de Prueba / Demo */}
          <div className="relative">
            <button
              onClick={() => setShowDevToolsMenu(!showDevToolsMenu)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 hover:text-black dark:hover:text-white bg-gray-100 hover:bg-gray-200 dark:bg-cardLight dark:hover:bg-gray-800 rounded-xl border border-gray-300 dark:border-white/10 transition-all cursor-pointer shadow-sm"
              title="Herramientas de demostración y testing"
            >
              <Wrench className="h-3.5 w-3.5 text-primary" />
              <span>Herramientas Demo</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {showDevToolsMenu && (
              <div className="absolute right-0 mt-2 w-52 bg-white dark:bg-[#121826] border border-gray-200 dark:border-white/10 rounded-2xl shadow-2xl p-2 z-50 flex flex-col gap-1 text-xs animate-in fade-in slide-in-from-top-2 duration-200">
                <span className="text-[10px] uppercase font-bold text-gray-400 px-2 py-1">Ambiente de Prueba</span>
                <button
                  onClick={() => {
                    handleLoadDemo();
                    setShowDevToolsMenu(false);
                    toast({ type: 'success', title: 'Datos Demo Cargados', description: 'Se inyectaron incidencias simuladas en Tucumán.' });
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg font-bold text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors flex items-center gap-2"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  + Cargar Incidencias Demo
                </button>
                <button
                  onClick={() => {
                    handleClearDemo();
                    setShowDevToolsMenu(false);
                    toast({ type: 'info', title: 'Demo Limpiado', description: 'Se retiraron los reportes de prueba.' });
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5 transition-colors flex items-center gap-2"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Limpiar Datos Demo
                </button>
                <div className="border-t border-gray-100 dark:border-white/5 my-0.5"></div>
                <button
                  onClick={() => {
                    handleResetDB();
                    setShowDevToolsMenu(false);
                    toast({ type: 'warning', title: 'Base Reiniciada', description: 'La memoria local ha vuelto al estado inicial.' });
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors flex items-center gap-2"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Reiniciar Base Completa
                </button>
              </div>
            )}
          </div>

          {/* Botón de Generación de Informe Ejecutivo Oficial */}
          <button
            onClick={() => setShowExecutiveReport(true)}
            title="Generar y Descargar Informe Ejecutivo Oficial para la Intendencia"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#154726] hover:bg-[#0e331a] text-white border border-[#5cb836]/40 shadow-sm transition-all cursor-pointer"
          >
            <span>📄 Informe Ejecutivo (PDF)</span>
          </button>

          <div className="hidden lg:flex flex-col items-end text-xs">
            <span className="text-black dark:text-white font-bold">{user.fullName}</span>
            <span className="text-gray-600 dark:text-gray-400 font-bold">Rol: {user.role}</span>
          </div>

          <button 
            onClick={() => setUser(null)}
            className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 flex items-center gap-1 text-xs bg-red-500/10 hover:bg-red-500/20 py-1.5 px-3 rounded-lg border border-red-500/20 focus-visible:ring-2 focus-visible:ring-primary cursor-pointer font-bold"
            aria-label="Cerrar sesión de operador"
          >
            <LogOut className="h-3.5 w-3.5" /> Salir
          </button>
        </div>
      </header>

      {/* Banner de Feedback Demo */}
      {demoMessage && (
        <div className="mx-6 md:mx-12 mt-3 bg-purple-900/60 border border-purple-500/40 p-2.5 px-4 rounded-xl text-xs text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-purple-300" />
            <span>{demoMessage}</span>
          </div>
          <button onClick={() => setDemoMessage(null)} className="text-purple-300 hover:text-white">✕</button>
        </div>
      )}

      {/* Grid de Métricas Principales (Consistentes en toda la aplicación) */}
      <section className="p-6 md:px-12 grid grid-cols-2 lg:grid-cols-5 gap-4 md:gap-6">
        <button
          onClick={() => {
            setActiveTab('table');
            setMetricFilter('ALL');
          }}
          className={`glass-card p-5 rounded-2xl flex items-center gap-4 text-left transition-all relative z-10 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
            metricFilter === 'ALL' && activeTab === 'table'
              ? 'ring-2 ring-primary bg-primary/5 shadow-lg shadow-primary/10 scale-[1.02] border-primary/30'
              : 'hover:scale-[1.01] hover:border-white/10 cursor-pointer'
          }`}
          aria-label="Filtrar por total de reportes"
        >
          <div className="p-3 rounded-xl bg-gray-500/10 text-gray-300">
            <ClipboardList className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{stats.total}</div>
            <div className="text-xs text-gray-300">Total de Reportes</div>
          </div>
        </button>

        <button
          onClick={() => {
            setActiveTab('table');
            setMetricFilter('OPEN');
          }}
          className={`glass-card p-5 rounded-2xl flex items-center gap-4 text-left transition-all relative z-10 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:outline-none ${
            metricFilter === 'OPEN' && activeTab === 'table'
              ? 'ring-2 ring-amber-500 bg-amber-500/5 shadow-lg shadow-amber-500/10 scale-[1.02] border-amber-500/30'
              : 'hover:scale-[1.01] hover:border-white/10 cursor-pointer'
          }`}
          aria-label="Filtrar por reportes abiertos"
        >
          <div className="p-3 rounded-xl bg-amber-500/10 text-amber-400">
            <Clock className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{stats.open}</div>
            <div className="text-xs text-gray-300">Reportes Abiertos</div>
          </div>
        </button>

        <button
          onClick={() => {
            setActiveTab('table');
            setMetricFilter('CLOSED');
          }}
          className={`glass-card p-5 rounded-2xl flex items-center gap-4 text-left transition-all relative z-10 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none ${
            metricFilter === 'CLOSED' && activeTab === 'table'
              ? 'ring-2 ring-green-500 bg-green-500/5 shadow-lg shadow-green-500/10 scale-[1.02] border-green-500/30'
              : 'hover:scale-[1.01] hover:border-white/10 cursor-pointer'
          }`}
          aria-label="Filtrar por reportes resueltos o cerrados"
        >
          <div className="p-3 rounded-xl bg-primary/10 text-primary">
            <CheckCircle className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{stats.closed}</div>
            <div className="text-xs text-gray-300">Resueltos / Cerrados</div>
          </div>
        </button>

        <button
          onClick={() => {
            setActiveTab('table');
            setMetricFilter('URGENT');
          }}
          className={`glass-card p-5 rounded-2xl flex items-center gap-4 text-left transition-all relative overflow-hidden group z-10 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none ${
            metricFilter === 'URGENT' && activeTab === 'table'
              ? 'ring-2 ring-red-500 bg-red-500/5 shadow-lg shadow-red-500/10 scale-[1.02] border-red-500/30'
              : 'hover:scale-[1.01] hover:border-white/10 cursor-pointer'
          }`}
          aria-label="Filtrar por reportes urgentes"
        >
          <div className="absolute top-0 right-0 h-full w-1.5 bg-red-500"></div>
          <div className="p-3 rounded-xl bg-red-500/10 text-red-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white flex items-center gap-1.5">
              {stats.urgent}
              {stats.urgent > 0 && <span className="flex h-2 w-2 rounded-full bg-red-500 animate-ping"></span>}
            </div>
            <div className="text-xs text-gray-300">Reportes Urgentes</div>
          </div>
        </button>

        <button
          onClick={() => {
            setActiveTab('crews');
            setMetricFilter('ALL');
          }}
          className={`glass-card p-5 rounded-2xl flex items-center gap-4 text-left transition-all relative z-10 focus-visible:ring-2 focus-visible:ring-accent-blue focus-visible:outline-none ${
            activeTab === 'crews'
              ? 'ring-2 ring-accent-blue bg-accent-blue/5 shadow-lg shadow-accent-blue/10 scale-[1.02] border-accent-blue/30'
              : 'hover:scale-[1.01] hover:border-white/10 cursor-pointer'
          }`}
          aria-label="Ver gestión de cuadrillas"
        >
          <div className="p-3 rounded-xl bg-accent-blue/10 text-accent-blue">
            <Users className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold text-white">{stats.activeCrews}</div>
            <div className="text-xs text-gray-300">Cuadrillas Activas</div>
          </div>
        </button>
      </section>

      {/* Tabs y Panel de Control Principal */}
      <main className="flex-1 px-6 md:px-12 pb-12 flex flex-col gap-6">
        {/* Selectores de Pestaña */}
        <div className="flex flex-wrap bg-card/60 p-1.5 rounded-xl border border-white/5 self-start gap-1">
          <button 
            onClick={() => setActiveTab('map')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'map' ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-gray-300 hover:text-white'
            }`}
          >
            <MapIcon className="h-4.5 w-4.5" />
            Mapa de Operaciones
          </button>
          <button 
            onClick={() => setActiveTab('crews')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'crews' ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-gray-300 hover:text-white'
            }`}
          >
            <Users className="h-4.5 w-4.5" />
            Gestión de Cuadrillas
          </button>
          <button 
            onClick={() => setActiveTab('table')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'table' ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-gray-300 hover:text-white'
            }`}
          >
            <ClipboardList className="h-4.5 w-4.5" />
            Historial e Incidencias
          </button>
          <button 
            onClick={() => setActiveTab('analytics')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all border border-transparent focus-visible:ring-2 focus-visible:ring-primary ${
              activeTab === 'analytics' ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-gray-300 hover:text-white hover:border-primary/20'
            }`}
          >
            <BarChart3 className="h-4.5 w-4.5" />
            Analíticas del Municipio
          </button>
        </div>

        {/* Banner de Filtro Activo */}
        {activeTab === 'table' && metricFilter !== 'ALL' && (
          <div className="bg-primary/10 border border-primary/20 p-3 rounded-xl flex items-center justify-between text-xs text-gray-200 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 text-primary" />
              <span>
                Filtro activo desde el panel superior: Mostrando únicamente <strong>{
                  metricFilter === 'OPEN' ? 'Reportes Abiertos' :
                  metricFilter === 'CLOSED' ? 'Reportes Resueltos / Cerrados' :
                  metricFilter === 'URGENT' ? 'Reportes Urgentes' :
                  metricFilter === 'PENDIENTE' ? 'Reportes Pendientes' :
                  metricFilter === 'ASIGNADO' ? 'Reportes Asignados' :
                  metricFilter === 'EN_PROCESO' ? 'Reportes En Proceso' :
                  metricFilter === 'RESUELTO' ? 'Reportes Resueltos' :
                  metricFilter === 'RECHAZADO' ? 'Reportes Rechazados' : metricFilter
                }</strong>.
              </span>
            </div>
            <button 
              onClick={() => setMetricFilter('ALL')}
              className="text-primary font-bold hover:underline bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20 focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              Mostrar todos
            </button>
          </div>
        )}

        {/* Contenido de la pestaña */}
        <div key={activeTab} className="flex-1 animate-in fade-in-50 slide-in-from-bottom-3 duration-300 ease-out">
          {activeTab === 'map' && (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
              <div className="lg:col-span-3">
                <MapDashboard 
                  reports={reports} 
                  crews={crews} 
                  onSelectReport={(rep) => setSelectedReport(rep)}
                  selectedReport={selectedReport}
                />
              </div>
              <div className="lg:col-span-1">
                {selectedReport ? (
                  <div className="glass-card p-5 md:p-6 rounded-2xl flex flex-col gap-4 border border-gray-300 dark:border-white/10 sticky top-24 shadow-xl">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-full uppercase border ${
                          selectedReport.priority === 'CRITICA' ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30' :
                          selectedReport.priority === 'ALTA' ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/30' :
                          selectedReport.priority === 'MEDIA' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30' :
                          'bg-primary/10 text-primary border-primary/30'
                        }`}>
                          Prioridad {selectedReport.priority || 'NORMAL'}
                        </span>
                        {(selectedReport.isDemo || selectedReport.id.startsWith('demo_rep_') || selectedReport.description?.startsWith('[DEMO]')) && (
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                            DEMO
                          </span>
                        )}
                      </div>
                      <button 
                        onClick={() => setSelectedReport(null)}
                        className="text-gray-500 hover:text-black dark:text-gray-400 dark:hover:text-white p-1 rounded-lg hover:bg-gray-200 dark:hover:bg-white/10 transition-colors"
                        aria-label="Cerrar panel de detalle de reporte"
                      >
                        ✕
                      </button>
                    </div>

                    {/* Foto disponible con fallback claro */}
                    <div className="rounded-xl overflow-hidden h-44 relative bg-gray-100 dark:bg-black/40 border border-gray-200 dark:border-white/10 flex items-center justify-center">
                      {selectedReport.imageUrl ? (
                        <img 
                          src={getImageUrl(selectedReport.imageUrl)} 
                          alt={selectedReport.category} 
                          className="object-cover w-full h-full"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?w=600&auto=format&fit=crop';
                          }}
                        />
                      ) : (
                        <div className="text-center p-4 text-xs text-gray-500 font-bold">
                          Sin fotografía adjunta registrada
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-gray-900 dark:text-white">{selectedReport.category}</h3>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase border ${statusBadge(selectedReport.status)}`}>
                          {selectedReport.status ? selectedReport.status.replace('_', ' ') : 'DESCONOCIDO'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 dark:text-gray-400 font-bold">
                        Reportado el: {selectedReport.createdAt ? new Date(selectedReport.createdAt).toLocaleString() : 'Fecha no especificada'}
                      </p>
                      {selectedReport.citizenName ? (
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 font-bold">
                          Informado por: <span className="text-gray-900 dark:text-white font-bold">{selectedReport.citizenName}</span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-gray-500 italic font-bold">Vecino anónimo de Tucumán</p>
                      )}
                    </div>

                    {/* Descripción con texto explicativo si está vacío */}
                    <div className="p-3 bg-gray-50 dark:bg-black/20 rounded-xl border border-gray-200 dark:border-white/5">
                      <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400 block mb-1">
                        Descripción del Incidente:
                      </span>
                      <p className="text-xs text-gray-800 dark:text-gray-200 font-bold leading-relaxed">
                        {selectedReport.description && selectedReport.description.trim().length > 0 
                          ? selectedReport.description 
                          : 'No se ingresó una descripción textual adicional para este foco.'}
                      </p>
                    </div>

                    {/* Cuadrilla asignada */}
                    <div className="p-3 bg-gray-50 dark:bg-black/20 rounded-xl border border-gray-200 dark:border-white/5 text-xs flex justify-between items-center">
                      <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400">
                        Cuadrilla Asignada:
                      </span>
                      <span className="font-bold text-gray-900 dark:text-white">
                        {selectedReport.crewId 
                          ? (crews.find((c: any) => c.id === selectedReport.crewId)?.name || 'Cuadrilla Asignada')
                          : <span className="text-amber-600 dark:text-amber-400 italic">Pendiente de asignación</span>}
                      </span>
                    </div>

                    <div className="border-t border-gray-200 dark:border-white/10 pt-3 flex flex-col gap-2">
                      <div className="flex flex-col gap-1">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-gray-600 dark:text-gray-400 font-bold uppercase tracking-wider text-[10px]">
                            Índice de Prioridad:
                          </span>
                          <span className="font-bold text-gray-900 dark:text-white text-xs">
                            {selectedReport.priorityScore ? selectedReport.priorityScore.toFixed(1) : '0.0'} / 100
                          </span>
                        </div>
                        <div className="h-2 w-full bg-gray-200 dark:bg-black/40 rounded-full overflow-hidden border border-gray-300 dark:border-white/5">
                          <div 
                            className={`h-full rounded-full transition-all duration-500 ${
                              (selectedReport.priorityScore || 0) >= 80 ? 'bg-red-500' :
                              (selectedReport.priorityScore || 0) >= 60 ? 'bg-orange-500' :
                              'bg-primary'
                            }`}
                            style={{ width: `${Math.min(100, selectedReport.priorityScore || 10)}%` }}
                          ></div>
                        </div>
                      </div>
                      
                      <div className="flex items-center justify-between text-[11px] text-gray-600 dark:text-gray-400 font-bold pt-1">
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-primary" />
                          Coordenadas GPS:
                        </span>
                        <span className="font-mono text-gray-900 dark:text-white font-bold">
                          {selectedReport.latitude ? selectedReport.latitude.toFixed(5) : '0.00000'}, {selectedReport.longitude ? selectedReport.longitude.toFixed(5) : '0.00000'}
                        </span>
                      </div>
                    </div>

                    {selectedReport.status === 'PENDIENTE' && (
                      <button 
                        onClick={() => {
                          setActiveTab('crews');
                        }}
                        className="w-full bg-primary hover:bg-primary-dark text-white font-bold py-2.5 rounded-xl transition-all shadow-md shadow-primary/20 text-xs focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
                      >
                        Asignar Cuadrilla a este Foco
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="glass-card p-6 rounded-2xl flex flex-col gap-5 border border-white/5 animate-in fade-in-50 duration-300">
                    <div>
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <ClipboardList className="h-4.5 w-4.5 text-primary" />
                        Distribución de Incidencias
                      </h4>
                      <p className="text-[10px] text-gray-400 mt-1">Desglose de focos de basura por tipo en Tucumán.</p>
                    </div>

                    <div className="flex flex-col gap-3.5">
                      {categoryDistribution.map((item) => {
                        const barColors: Record<string, string> = {
                          BASURAL: 'bg-gradient-to-r from-blue-500 to-cyan-500 glow-blue',
                          ALCANTARILLA: 'bg-gradient-to-r from-cyan-400 to-teal-400',
                          ESCOMBROS: 'bg-gradient-to-r from-orange-400 to-amber-500 glow-orange',
                          PELIGROSO: 'bg-gradient-to-r from-red-500 to-orange-500 glow-red',
                          OTROS: 'bg-gradient-to-r from-gray-500 to-gray-400',
                        };

                        const color = barColors[item.category] || 'bg-primary';

                        return (
                          <div key={item.category} className="flex flex-col gap-1">
                            <div className="flex justify-between items-center text-xs">
                              <span className="font-semibold text-gray-300 text-[9px] uppercase tracking-wider">{item.category}</span>
                              <span className="font-bold text-white text-[10px]">{item.count} ({item.percentage.toFixed(0)}%)</span>
                            </div>
                            <div className="h-1.5 w-full bg-black/40 rounded-full overflow-hidden border border-white/5 p-[1px]">
                              <div 
                                className={`h-full rounded-full transition-all duration-700 ${color}`}
                                style={{ width: `${item.percentage}%` }}
                              ></div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="border-t border-white/5 pt-4 text-center">
                      <p className="text-[10px] text-gray-400">Haz clic en un marcador del mapa para ver sus detalles específicos.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'crews' && (
            <CrewsPanel 
              crews={crews} 
              reports={reports} 
              backendUrl={hasRemoteApi ? backendUrl : ''}
              onRouteGenerated={loadData}
              apiOnline={apiOnline && hasRemoteApi}
              onLocalUpdate={(updatedCrews, updatedReports) => {
                setCrews(updatedCrews);
                setReports(updatedReports);
                saveAllCrews(updatedCrews);
                saveAllReports(updatedReports);
                setStats(getReportStats());
                pushRemoteReports(updatedReports).catch(() => {});
              }}
            />
          )}

          {activeTab === 'table' && (
            <ReportsTable 
              reports={reports} 
              crews={crews} 
              backendUrl={hasRemoteApi ? backendUrl : ''}
              onReportUpdated={loadData}
              apiOnline={apiOnline && hasRemoteApi}
              statusFilter={metricFilter}
              setStatusFilter={setMetricFilter}
              onLocalUpdate={(updatedReports) => {
                setReports(updatedReports);
                saveAllReports(updatedReports);
                setStats(getReportStats());
                pushRemoteReports(updatedReports).catch(() => {});
              }}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsDashboard 
              reports={reports} 
              crews={crews} 
              onLoadDemo={handleLoadDemo}
            />
          )}
        </div>
      </main>

      {/* Panel de Toasts Notificadores Flotantes */}
      <div className="fixed bottom-5 right-5 z-[9999] flex flex-col gap-3.5 max-w-sm w-full pointer-events-none">
        {toasts.map((t) => {
          const priorityColors: Record<string, string> = {
            CRITICA: 'border-red-500 bg-red-500/10 text-red-400 glow-red',
            ALTA: 'border-orange-500 bg-orange-500/10 text-orange-400 glow-orange',
            MEDIA: 'border-amber-500 bg-amber-500/10 text-amber-400 glow-amber',
            BAJA: 'border-green-500 bg-green-500/10 text-green-400 glow-green'
          };
          const borderStyle = priorityColors[t.report.priority] || 'border-white/10 bg-black/80';
          
          return (
            <div 
              key={t.id} 
              className={`pointer-events-auto w-full p-4 rounded-2xl border backdrop-blur-md shadow-2xl flex gap-3.5 animate-in slide-in-from-right-10 fade-in duration-300 ${borderStyle}`}
            >
              <div className="h-12 w-12 rounded-xl overflow-hidden bg-black/40 border border-white/5 flex-shrink-0 relative">
                <img 
                  src={getImageUrl(t.report.imageUrl)} 
                  alt={t.report.category} 
                  className="object-cover w-full h-full"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?w=600&auto=format&fit=crop';
                  }}
                />
              </div>

              <div className="flex-1 flex flex-col gap-0.5">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-white text-xs tracking-wide uppercase">{t.report.category}</span>
                  <span className="text-[8px] text-gray-400 font-sans">Hace unos instantes</span>
                </div>
                <p className="text-[10px] text-gray-300 line-clamp-2 mt-0.5 font-sans leading-relaxed">
                  {t.report.description || 'Nuevo incidente registrado en la zona.'}
                </p>
                <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-white/5">
                  <span className="text-[8px] text-gray-400 flex items-center gap-1 font-sans">
                    <MapPin className="h-3 w-3 text-primary" /> 
                    {t.report.latitude?.toFixed(5)}, {t.report.longitude?.toFixed(5)}
                  </span>
                  <button 
                    onClick={() => {
                      setSelectedReport(t.report);
                      setActiveTab('map');
                      setToasts(prev => prev.filter(item => item.id !== t.id));
                    }}
                    className="text-[9px] font-bold text-white bg-primary/20 hover:bg-primary py-1 px-2.5 rounded-lg border border-primary/20 transition-all font-sans cursor-pointer"
                  >
                    Ver en Mapa
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal de Informe Ejecutivo Oficial */}
      {showExecutiveReport && (
        <ExecutiveReportModal
          reports={reports}
          crews={crews}
          stats={stats}
          onClose={() => setShowExecutiveReport(false)}
        />
      )}
    </div>
  );
}
