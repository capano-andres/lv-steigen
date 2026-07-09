import React, { useState, useEffect, useRef } from 'react';
import { db, catalogDb, catalogStorage } from '../firebase';
import { doc, getDoc, setDoc, deleteField } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import Modal from './Modal';
import Spinner from './Spinner';
import { normalizarTexto, buscarPorTextoNormalizado } from '../utils/textoPlato';
import './ImagenesMenu.css';

const DIAS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes'];

function extraerTextosDeMenu(menuData) {
  const textos = new Set();
  if (!menuData?.dias) return textos;
  DIAS.forEach((dia) => {
    const diaData = menuData.dias[dia];
    if (!diaData || diaData.esFeriado) return;
    Object.entries(diaData).forEach(([key, value]) => {
      if (key === 'esFeriado') return;
      if (key === 'sandwichMiga' && value?.tipo) { textos.add(value.tipo.trim()); return; }
      if (key === 'ensaladas' && value?.ensalada1) { textos.add(value.ensalada1.trim()); return; }
      if (typeof value === 'string' && value.trim()) textos.add(value.trim());
    });
  });
  return textos;
}

function comprimirAWebp(file, maxWidth = 1000, calidad = 0.8) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(objectUrl);
        blob ? resolve(blob) : reject(new Error('No se pudo procesar la imagen'));
      }, 'image/webp', calidad);
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Archivo de imagen inválido')); };
    img.src = objectUrl;
  });
}

const slugify = (texto) => normalizarTexto(texto).replace(/\s+/g, '-').slice(0, 60);

const ImagenesMenu = ({ readOnly = false }) => {
  const [textos, setTextos] = useState([]);
  const [imagenes, setImagenes] = useState({}); // { textoOriginal: { url, path } }
  const [loading, setLoading] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [progreso, setProgreso] = useState({});
  const [subiendo, setSubiendo] = useState({});
  const [nuevoTexto, setNuevoTexto] = useState('');
  const [modal, setModal] = useState({ isOpen: false, title: '', message: '', type: 'info' });
  const fileInputsRef = useRef({});

  useEffect(() => { cargarDatos(); }, []);

  const cargarDatos = async () => {
    setLoading(true);
    try {
      const [menuActualSnap, menuProximaSnap, catalogoSnap] = await Promise.all([
        getDoc(doc(db, 'menus', 'menuActual')),
        getDoc(doc(db, 'menus', 'menuProxima')),
        getDoc(doc(catalogDb, 'config', 'textoImagenes'))
      ]);
      // Mapa normalizado -> texto original: evita duplicados como "Dieta Blanda." vs "Dieta Blanda"
      // (misma clave normalizada), quedándose con la primera forma vista.
      const textosPorNormalizado = new Map();
      const agregarTexto = (t) => {
        const norm = normalizarTexto(t);
        if (norm && !textosPorNormalizado.has(norm)) textosPorNormalizado.set(norm, t);
      };
      if (menuActualSnap.exists()) extraerTextosDeMenu(menuActualSnap.data()).forEach(agregarTexto);
      if (menuProximaSnap.exists()) extraerTextosDeMenu(menuProximaSnap.data()).forEach(agregarTexto);
      const catalogoData = catalogoSnap.exists() ? catalogoSnap.data() : {};
      Object.keys(catalogoData).forEach(agregarTexto);
      setImagenes(catalogoData);
      setTextos(Array.from(textosPorNormalizado.values()).sort((a, b) => a.localeCompare(b, 'es')));
    } catch (error) {
      console.error('Error al cargar imágenes de menú:', error);
      setModal({ isOpen: true, title: 'Error', message: 'No se pudieron cargar los datos: ' + error.message, type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const buscarImagenExistente = (texto) => {
    const match = buscarPorTextoNormalizado(imagenes, texto);
    return match ? { textoGuardado: match[0], ...match[1] } : null;
  };

  const handleSubirImagen = async (texto, file) => {
    if (readOnly || !file) return;
    setSubiendo(prev => ({ ...prev, [texto]: true }));
    setProgreso(prev => ({ ...prev, [texto]: 0 }));
    try {
      const existente = buscarImagenExistente(texto);
      const blob = await comprimirAWebp(file);
      const path = `platos/${slugify(texto)}-${Date.now()}.webp`;
      const storageRef = ref(catalogStorage, path);
      const uploadTask = uploadBytesResumable(storageRef, blob, { contentType: 'image/webp' });
      await new Promise((resolve, reject) => {
        uploadTask.on('state_changed',
          (snap) => setProgreso(prev => ({ ...prev, [texto]: Math.round((snap.bytesTransferred / snap.totalBytes) * 100) })),
          reject, resolve);
      });
      const url = await getDownloadURL(uploadTask.snapshot.ref);
      if (existente?.path && existente.path !== path) {
        try { await deleteObject(ref(catalogStorage, existente.path)); } catch (e) { /* puede no existir */ }
      }
      if (existente?.textoGuardado && existente.textoGuardado !== texto) {
        await setDoc(doc(catalogDb, 'config', 'textoImagenes'), { [existente.textoGuardado]: deleteField() }, { merge: true });
      }
      await setDoc(doc(catalogDb, 'config', 'textoImagenes'), { [texto]: { url, path } }, { merge: true });
      setImagenes(prev => {
        const copy = { ...prev };
        if (existente?.textoGuardado && existente.textoGuardado !== texto) delete copy[existente.textoGuardado];
        copy[texto] = { url, path };
        return copy;
      });
    } catch (error) {
      console.error('Error al subir imagen:', error);
      setModal({ isOpen: true, title: 'Error', message: 'No se pudo subir la imagen: ' + error.message, type: 'error' });
    } finally {
      setSubiendo(prev => ({ ...prev, [texto]: false }));
      setProgreso(prev => ({ ...prev, [texto]: 0 }));
    }
  };

  const handleEliminarImagen = (texto) => {
    if (readOnly) return;
    const existente = buscarImagenExistente(texto);
    if (!existente) return;
    setModal({
      isOpen: true, title: 'Confirmar eliminación',
      message: `¿Eliminar la imagen de "${texto}"?`, type: 'warning',
      actions: [
        { label: 'Cancelar', type: 'secondary', onClick: () => setModal({ isOpen: false, title: '', message: '', type: 'info' }) },
        {
          label: 'Eliminar', type: 'danger', onClick: async () => {
            setModal({ isOpen: false, title: '', message: '', type: 'info' });
            try {
              if (existente.path) { try { await deleteObject(ref(catalogStorage, existente.path)); } catch (e) { /* puede no existir */ } }
              await setDoc(doc(catalogDb, 'config', 'textoImagenes'), { [existente.textoGuardado]: deleteField() }, { merge: true });
              setImagenes(prev => { const copy = { ...prev }; delete copy[existente.textoGuardado]; return copy; });
            } catch (error) {
              setModal({ isOpen: true, title: 'Error', message: 'No se pudo eliminar: ' + error.message, type: 'error' });
            }
          }
        }
      ]
    });
  };

  const handleAgregarTextoManual = () => {
    const texto = nuevoTexto.trim();
    if (!texto) return;
    if (!textos.some(t => normalizarTexto(t) === normalizarTexto(texto))) {
      setTextos(prev => [...prev, texto].sort((a, b) => a.localeCompare(b, 'es')));
    }
    setNuevoTexto('');
  };

  const textosFiltrados = textos.filter(t => normalizarTexto(t).includes(normalizarTexto(busqueda)));
  const conImg = textos.filter(t => buscarImagenExistente(t)).length;
  const sinImg = textos.length - conImg;

  if (loading) return <Spinner />;

  return (
    <div className="imagenes-menu-container">
      <Modal
        isOpen={modal.isOpen}
        onClose={() => setModal({ isOpen: false, title: '', message: '', type: 'info' })}
        title={modal.title}
        message={modal.message}
        type={modal.type}
        actions={modal.actions}
      />

      <div className="imagenes-menu-header">
        <h2>🖼️ Imágenes de Menús</h2>
        <p className="imagenes-menu-desc">
          Asociá una imagen a cada texto de plato. La imagen se buscará por el texto exacto,
          independientemente de la opción o el día en que aparezca.
        </p>
        <div className="imagenes-stats">
          <span className="stat-badge stat-ok">✅ {conImg} con imagen</span>
          <span className="stat-badge stat-warn">⚠️ {sinImg} sin imagen</span>
        </div>
      </div>

      <div className="imagenes-busqueda">
        <input
          type="text"
          placeholder="🔍 Buscar plato..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="busqueda-input"
        />
      </div>

      {!readOnly && (
        <div className="imagenes-agregar-manual">
          <input
            type="text"
            placeholder="✏️ Agregar plato manualmente..."
            value={nuevoTexto}
            onChange={(e) => setNuevoTexto(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAgregarTextoManual()}
            className="busqueda-input"
          />
          <button className="btn-agregar-manual" onClick={handleAgregarTextoManual} disabled={!nuevoTexto.trim()}>
            + Agregar
          </button>
        </div>
      )}

      <div className="imagenes-grid">
        {textosFiltrados.map((texto) => {
          const existente = buscarImagenExistente(texto);
          const estaSubiendo = subiendo[texto];
          const prog = progreso[texto] ?? 0;

          return (
            <div key={texto} className={`imagen-card ${existente ? 'has-image' : 'no-image'}`}>
              <div className="imagen-card-texto" title={texto}>
                {texto.length > 80 ? texto.slice(0, 80) + '…' : texto}
              </div>

              <div className="imagen-preview-area">
                {estaSubiendo ? (
                  <div className="upload-progress-wrapper">
                    <div className="upload-progress-bar" style={{ width: `${prog}%` }} />
                    <span className="upload-progress-text">{prog}%</span>
                  </div>
                ) : existente ? (
                  <img
                    src={existente.url}
                    alt={texto}
                    className="imagen-preview"
                    onError={(e) => { e.target.style.display = 'none'; }}
                  />
                ) : (
                  <div className="imagen-placeholder">
                    <span>📷</span>
                    <small>Sin imagen</small>
                  </div>
                )}
              </div>

              {!readOnly && (
                <div className="imagen-card-actions">
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    ref={(el) => (fileInputsRef.current[texto] = el)}
                    onChange={(e) => handleSubirImagen(texto, e.target.files?.[0])}
                  />
                  <button
                    className="btn-upload"
                    onClick={() => fileInputsRef.current[texto]?.click()}
                    disabled={estaSubiendo}
                  >
                    {existente ? '📷 Cambiar' : '📷 Subir imagen'}
                  </button>
                  {existente && (
                    <button
                      className="btn-delete"
                      onClick={() => handleEliminarImagen(texto)}
                      disabled={estaSubiendo}
                    >
                      🗑️
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {textosFiltrados.length === 0 && (
        <div className="imagenes-empty">
          {busqueda ? (
            <p>No se encontraron platos con "<strong>{busqueda}</strong>"</p>
          ) : (
            <>
              <p>No hay textos de platos disponibles.</p>
              <p>Cargá un menú primero para ver los platos aquí.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default ImagenesMenu;
