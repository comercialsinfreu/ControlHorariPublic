import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  getDocs,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL, SITE_URL, configLista } from "./firebase-config.js";
import { descargarRegistroPdf, textoRegistro } from "./pdf-registro.js";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const mensajeEl = document.querySelector("#mensaje");
let auth;
let db;
let perfilActual = null;
let verificacionEnviada = false;
let personasPdf = [];

function mostrar(nombre) {
  for (const vista of document.querySelectorAll("[data-vista]")) {
    vista.hidden = vista.dataset.vista !== nombre;
  }
}

function mensaje(texto, tipo) {
  mensajeEl.hidden = !texto;
  mensajeEl.textContent = texto || "";
  mensajeEl.className = tipo || "aviso";
}

function textoError(error) {
  const codigo = error && error.code;
  const textos = {
    "auth/invalid-email": "El correo no es válido.",
    "auth/invalid-credential": "El correo o la contraseña no son correctos.",
    "auth/wrong-password": "El correo o la contraseña no son correctos.",
    "auth/user-not-found": "El correo o la contraseña no son correctos.",
    "auth/too-many-requests": "Demasiados intentos. Espera un poco y vuelve a probar.",
    "auth/operation-not-allowed": "En Firebase hay que activar el acceso por correo y contraseña.",
    "permission-denied": "No tienes permiso. Si eres empleado, el administrador tiene que autorizar tu correo en Firestore.",
  };
  if (codigo && textos[codigo]) return textos[codigo];
  if (error && error.message && !codigo) return error.message;
  return "No se ha podido completar. Inténtalo de nuevo.";
}

function correoDe(valor) {
  return String(valor || "").trim().toLowerCase();
}

function esAdmin(user) {
  return correoDe(user.email) === ADMIN_EMAIL;
}

function nombreDe(user) {
  const visible = String(user.displayName || "").trim();
  if (visible) return visible;
  if (esAdmin(user)) return "Administrador";
  const correo = correoDe(user.email);
  return correo.split("@")[0] || correo;
}

function isoLocal(fecha) {
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

function haceCuatroAnos() {
  const fecha = new Date();
  fecha.setFullYear(fecha.getFullYear() - 4);
  return isoLocal(fecha);
}

function fallo(texto) {
  throw new Error(texto);
}

function cargarJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "vendor/jspdf-2.5.2.umd.min.js";
    script.onload = () => {
      if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
      else reject(new Error("No se ha podido preparar el PDF."));
    };
    script.onerror = () => reject(new Error("No se ha podido cargar el PDF."));
    document.head.append(script);
  });
}

async function conBoton(boton, textoEspera, accion) {
  const texto = boton.textContent;
  boton.disabled = true;
  boton.textContent = textoEspera;
  try {
    await accion();
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

function pintarHorarios(contenedor, jornadas) {
  contenedor.replaceChildren();
  if (!jornadas.length) {
    const vacio = document.createElement("p");
    vacio.textContent = "Todavía no hay jornadas registradas.";
    contenedor.append(vacio);
    return;
  }

  const anos = new Map();
  for (const jornada of jornadas) {
    const [anio, mes] = jornada.fecha.split("-");
    if (!anos.has(anio)) anos.set(anio, new Map());
    const meses = anos.get(anio);
    if (!meses.has(mes)) meses.set(mes, []);
    meses.get(mes).push(jornada);
  }

  const hoy = new Date();
  const anioActual = String(hoy.getFullYear());
  const mesActual = String(hoy.getMonth() + 1).padStart(2, "0");

  for (const [anio, meses] of anos) {
    const detalleAnio = document.createElement("details");
    detalleAnio.open = anio === anioActual;
    const resumenAnio = document.createElement("summary");
    resumenAnio.textContent = anio;
    detalleAnio.append(resumenAnio);

    const clavesMes = [...meses.keys()].sort((a, b) => b.localeCompare(a));
    for (const mes of clavesMes) {
      const detalleMes = document.createElement("details");
      detalleMes.open = anio === anioActual && mes === mesActual;
      const resumenMes = document.createElement("summary");
      resumenMes.textContent = MESES[Number(mes) - 1] || mes;
      detalleMes.append(resumenMes);

      const dias = meses.get(mes).slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.inicio.localeCompare(a.inicio));
      for (const jornada of dias) {
        const linea = document.createElement("div");
        linea.className = "dia";
        const dia = document.createElement("span");
        dia.textContent = String(Number(jornada.fecha.slice(8)));
        const horas = document.createElement("span");
        horas.className = "horas";
        let texto = `${jornada.inicio}–${jornada.fin}`;
        if (jornada.pausaInicio && jornada.pausaFin) {
          texto += ` (pausa ${jornada.pausaInicio}–${jornada.pausaFin})`;
        }
        horas.append(document.createTextNode(texto));
        const anotado = textoRegistro(jornada.creadoEn);
        if (anotado) {
          const registro = document.createElement("span");
          registro.className = "registro";
          registro.textContent = `Anotado ${anotado}`;
          horas.append(registro);
        }
        linea.append(dia, horas);
        detalleMes.append(linea);
      }
      detalleAnio.append(detalleMes);
    }
    contenedor.append(detalleAnio);
  }
}

async function leerJornadas(campo, valor) {
  const desde = haceCuatroAnos();
  const consulta = query(collection(db, "jornadas"), where(campo, "==", valor));
  const snap = await getDocs(consulta);
  return snap.docs
    .map((item) => item.data())
    .filter((jornada) => jornada.fecha >= desde)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.inicio.localeCompare(a.inicio));
}

async function asegurarPerfil(user) {
  const ref = doc(db, "usuarios", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();

  const datos = {
    nombre: nombreDe(user),
    correo: correoDe(user.email),
    rol: esAdmin(user) ? "admin" : "empleado",
  };
  await setDoc(ref, datos);
  return datos;
}

async function cargarPersonas() {
  const select = document.querySelector("#elige-persona");
  const elegido = select.value;
  const snap = await getDocs(collection(db, "usuarios"));
  const personas = snap.docs
    .map((item) => item.data())
    .filter((persona) => persona.rol === "empleado")
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  select.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = personas.length ? "Elige a una persona" : "Todavía no ha entrado ninguna persona";
  select.append(vacio);

  for (const persona of personas) {
    const option = document.createElement("option");
    option.value = persona.correo;
    option.textContent = persona.nombre;
    select.append(option);
  }
  if ([...select.options].some((option) => option.value === elegido)) select.value = elegido;
}

function nombreReciente(jornadas) {
  const ordenadas = jornadas.slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || a.inicio.localeCompare(b.inicio));
  const ultima = ordenadas[ordenadas.length - 1];
  return (ultima && ultima.nombre) || "";
}

async function personasConHorario() {
  const desde = haceCuatroAnos();
  const snap = await getDocs(collection(db, "jornadas"));
  const porCorreo = new Map();
  for (const item of snap.docs) {
    const jornada = item.data();
    if (!jornada.fecha || jornada.fecha < desde) continue;
    const correo = correoDe(jornada.correo);
    if (!correo) continue;
    if (!porCorreo.has(correo)) porCorreo.set(correo, []);
    porCorreo.get(correo).push(jornada);
  }

  return [...porCorreo.entries()]
    .map(([correo, jornadas]) => ({
      correo,
      nombre: nombreReciente(jornadas) || correo,
      jornadas: jornadas.slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.inicio).localeCompare(String(b.inicio))),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

function actualizarBotonPdf() {
  const caja = document.querySelector("#elige-pdf");
  const marcadas = caja.querySelectorAll("input[value]:checked").length;
  const total = caja.querySelectorAll("input[value]").length;
  document.querySelector("#descargar-pdf").disabled = marcadas === 0;
  const todas = document.querySelector("#pdf-todas");
  if (todas) todas.checked = total > 0 && marcadas === total;
}

function pintarSeleccionPdf() {
  const caja = document.querySelector("#elige-pdf");
  const texto = document.querySelector("#texto-pdf");
  const boton = document.querySelector("#descargar-pdf");
  caja.replaceChildren();
  if (!personasPdf.length) {
    texto.textContent = "Todavía no hay horarios para descargar.";
    boton.disabled = true;
    return;
  }

  texto.textContent = "Elige a quiénes incluir. Solo aparecen personas con horarios de los últimos 4 años.";
  const todas = document.createElement("label");
  todas.className = "persona-pdf";
  const marcaTodas = document.createElement("input");
  marcaTodas.type = "checkbox";
  marcaTodas.id = "pdf-todas";
  const textoTodas = document.createElement("span");
  textoTodas.textContent = "Todas";
  todas.append(marcaTodas, textoTodas);
  caja.append(todas);
  marcaTodas.addEventListener("change", () => {
    for (const casilla of caja.querySelectorAll("input[value]")) casilla.checked = marcaTodas.checked;
    actualizarBotonPdf();
  });

  for (const persona of personasPdf) {
    const etiqueta = document.createElement("label");
    etiqueta.className = "persona-pdf";
    const casilla = document.createElement("input");
    casilla.type = "checkbox";
    casilla.value = persona.correo;
    casilla.addEventListener("change", actualizarBotonPdf);
    const nombre = document.createElement("span");
    nombre.textContent = persona.nombre;
    etiqueta.append(casilla, nombre);
    caja.append(etiqueta);
  }
  boton.disabled = true;
}

async function mostrarAdmin() {
  document.querySelector("#saludo-admin").textContent = "Hola. Desde aquí consultas los horarios.";
  mostrar("admin");
  await cargarPersonas();
  personasPdf = await personasConHorario();
  pintarSeleccionPdf();
}

async function mostrarEmpleado() {
  document.querySelector("#saludo-empleado").textContent = `Hola, ${perfilActual.nombre}.`;
  document.querySelector("#fecha").value = isoLocal(new Date());
  document.querySelector("#fecha").max = isoLocal(new Date());
  document.querySelector("#fecha").min = haceCuatroAnos();
  mostrar("empleado");
  const jornadas = await leerJornadas("uid", auth.currentUser.uid);
  pintarHorarios(document.querySelector("#horarios-empleado"), jornadas);
}

async function enviarVerificacion(user) {
  await sendEmailVerification(user, { url: SITE_URL, handleCodeInApp: false });
  verificacionEnviada = true;
}

async function mostrarVerificacion(user) {
  document.querySelector("#texto-verificar").textContent = `Te hemos enviado un enlace a ${correoDe(user.email)}. Ábrelo y después pulsa el botón de abajo. Si no lo ves, mira el spam.`;
  mostrar("verificar");
  if (!verificacionEnviada) {
    try {
      await enviarVerificacion(user);
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  }
}

async function entrarSiConfirmado(user) {
  await user.reload();
  await user.getIdToken(true);
  if (!user.emailVerified) {
    mensaje("El correo todavía no está confirmado. Abre el enlace y vuelve a intentarlo.", "error");
    return;
  }
  mensaje("");
  perfilActual = await asegurarPerfil(user);
  await mostrarEmpleado();
}

document.querySelector("#form-entrar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button");
  await conBoton(boton, "Entrando…", async () => {
    try {
      await signInWithEmailAndPassword(auth, correoDe(datos.get("correo")), String(datos.get("pass")));
      mensaje("");
      formulario.reset();
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#ya-confirme").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Comprobando…", async () => {
    try {
      await entrarSiConfirmado(auth.currentUser);
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#reenviar").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Enviando…", async () => {
    try {
      await enviarVerificacion(auth.currentUser);
      mensaje("Hemos vuelto a enviar el enlace. Mira también el spam.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#elige-persona").addEventListener("change", async (evento) => {
  const correo = evento.currentTarget.value;
  const contenedor = document.querySelector("#horarios-admin");
  contenedor.replaceChildren();
  if (!correo) return;
  try {
    const jornadas = await leerJornadas("correo", correo);
    pintarHorarios(contenedor, jornadas);
  } catch (error) {
    mensaje(textoError(error), "error");
  }
});

document.querySelector("#form-jornada").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button[type=submit]");
  await conBoton(boton, "Registrando…", async () => {
    try {
      const fecha = String(datos.get("fecha"));
      const inicio = String(datos.get("inicio"));
      const fin = String(datos.get("fin"));
      const hoy = isoLocal(new Date());
      if (fecha > hoy) fallo("La fecha no puede ser posterior a hoy.");
      if (fecha < haceCuatroAnos()) fallo("Solo se pueden registrar jornadas de los últimos 4 años.");
      if (fin <= inicio) fallo("La hora de fin tiene que ser posterior a la de inicio.");

      const jornada = {
        uid: auth.currentUser.uid,
        correo: correoDe(auth.currentUser.email),
        nombre: perfilActual.nombre,
        fecha,
        inicio,
        fin,
        creadoEn: serverTimestamp(),
      };

      const pausaAbierta = document.querySelector("#pausa").open;
      if (pausaAbierta) {
        const pausaInicio = String(datos.get("pausaInicio") || "");
        const pausaFin = String(datos.get("pausaFin") || "");
        if (!pausaInicio || !pausaFin) fallo("Escribe el inicio y el fin de la pausa, o ciérrala si no quieres anotarla.");
        if (pausaFin <= pausaInicio) fallo("El fin de la pausa tiene que ser posterior al inicio.");
        if (pausaInicio < inicio || pausaFin > fin) fallo("La pausa tiene que estar dentro de la jornada.");
        jornada.pausaInicio = pausaInicio;
        jornada.pausaFin = pausaFin;
      }

      await addDoc(collection(db, "jornadas"), jornada);
      document.querySelector("#inicio").value = "";
      document.querySelector("#fin").value = "";
      document.querySelector("#pausa-inicio").value = "";
      document.querySelector("#pausa-fin").value = "";
      document.querySelector("#pausa").open = false;
      const jornadas = await leerJornadas("uid", auth.currentUser.uid);
      pintarHorarios(document.querySelector("#horarios-empleado"), jornadas);
      mensaje("Jornada registrada.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

async function salir() {
  verificacionEnviada = false;
  perfilActual = null;
  await signOut(auth);
  mensaje("");
  mostrar("login");
}

document.querySelector("#descargar-pdf").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Descargando…", async () => {
    try {
      const elegidos = new Set(
        [...document.querySelectorAll("#elige-pdf input[value]:checked")].map((casilla) => casilla.value),
      );
      const personas = personasPdf.filter((persona) => elegidos.has(persona.correo));
      if (!personas.length) return;
      const hoy = isoLocal(new Date());
      const jsPDF = await cargarJsPDF();
      descargarRegistroPdf(jsPDF, personas, {
        desde: haceCuatroAnos(),
        hasta: hoy,
        generado: new Date(),
      });
      mensaje("PDF descargado.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#salir-admin").addEventListener("click", salir);
document.querySelector("#salir-empleado").addEventListener("click", salir);
document.querySelector("#salir-verificar").addEventListener("click", salir);

async function arrancar() {
  mostrar("login");
  if (!configLista()) {
    mensaje("Falta rellenar firebase-config.js con los datos del proyecto de Firebase.", "aviso");
    for (const boton of document.querySelectorAll("button")) boton.disabled = true;
    return;
  }

  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = "ca";
  db = getFirestore(app);

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      perfilActual = null;
      mostrar("login");
      return;
    }
    try {
      if (!esAdmin(user) && !user.emailVerified) {
        await mostrarVerificacion(user);
        return;
      }
      perfilActual = await asegurarPerfil(user);
      mensaje("");
      if (perfilActual.rol === "admin") await mostrarAdmin();
      else await mostrarEmpleado();
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
}

arrancar();
