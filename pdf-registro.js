const MESES = ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"];

function textoFecha(iso) {
  const [anio, mes, dia] = String(iso).split("-");
  return `${Number(dia)} de ${MESES[Number(mes) - 1]} de ${anio}`;
}

function textoCorto(iso) {
  const [anio, mes, dia] = String(iso).split("-");
  return `${dia}/${mes}/${anio}`;
}

function pausaDe(jornada) {
  if (jornada.pausaInicio && jornada.pausaFin) return `${jornada.pausaInicio} a ${jornada.pausaFin}`;
  return "";
}

function fechaRegistro(valor) {
  if (!valor) return null;
  if (typeof valor.toDate === "function") return valor.toDate();
  if (valor instanceof Date) return valor;
  if (typeof valor === "string") {
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? null : fecha;
  }
  if (typeof valor.seconds === "number") return new Date(valor.seconds * 1000);
  return null;
}

export function textoRegistro(valor) {
  const fecha = fechaRegistro(valor);
  if (!fecha) return "";
  const dia = String(fecha.getDate()).padStart(2, "0");
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const hora = String(fecha.getHours()).padStart(2, "0");
  const minuto = String(fecha.getMinutes()).padStart(2, "0");
  return `${dia}/${mes}/${fecha.getFullYear()} ${hora}:${minuto}`;
}

export function crearRegistroPdf(jsPDF, personas, opciones) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margen = 15;
  const ancho = 180;
  const limite = 275;
  let y = margen;
  const generado = opciones.generado;
  const hora = `${String(generado.getHours()).padStart(2, "0")}:${String(generado.getMinutes()).padStart(2, "0")}`;

  function nuevaPagina() {
    doc.addPage();
    y = margen;
  }

  function espacio(alto) {
    if (y + alto > limite) nuevaPagina();
  }

  function jornadasDe(persona) {
    return persona.jornadas
      .filter((jornada) => jornada.fecha >= opciones.desde && jornada.fecha <= opciones.hasta)
      .slice()
      .sort((a, b) =>
        String(a.fecha || "").localeCompare(String(b.fecha || ""))
        || String(a.inicio || "").localeCompare(String(b.inicio || ""))
        || String(a.fin || "").localeCompare(String(b.fin || "")));
  }

  const preparados = personas
    .map((persona) => ({ ...persona, jornadas: jornadasDe(persona) }))
    .filter((persona) => persona.jornadas.length);
  const soloNovaris = preparados.length > 0 && preparados.every((persona) => persona.empresa === "Novaris Europa");

  function dibujarLogo(alto, arriba) {
    if (!opciones.logo) return 0;
    const anchoLogo = alto * (945 / 635);
    doc.addImage(opciones.logo, "PNG", margen + ancho - anchoLogo, arriba, anchoLogo, alto);
    return anchoLogo;
  }

  if (soloNovaris) dibujarLogo(24, 11);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Registre de jornada", margen, y);
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Del ${textoFecha(opciones.desde)} al ${textoFecha(opciones.hasta)}.`, margen, y);
  y += 6;
  doc.text(`Generat el ${textoFecha(opciones.hasta)} a les ${hora}.`, margen, y);
  y += 8;

  const columnas = [
    { titulo: "Data", x: margen },
    { titulo: "Inici", x: margen + 32 },
    { titulo: "Fi", x: margen + 52 },
    { titulo: "Pausa", x: margen + 72 },
  ];

  function cabeceraTabla() {
    espacio(8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    for (const columna of columnas) doc.text(columna.titulo, columna.x, y);
    y += 2;
    doc.setDrawColor(180);
    doc.line(margen, y, margen + ancho, y);
    y += 5;
  }

  for (const persona of preparados) {
    const jornadas = persona.jornadas;
    const logoPersona = !soloNovaris && persona.empresa === "Novaris Europa";
    const huecoLogo = logoPersona ? 18 * (945 / 635) + 4 : 0;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    const nombre = doc.splitTextToSize(persona.nombre || persona.correo, ancho - huecoLogo);
    espacio(16 + nombre.length * 6 + (persona.empresa ? 5 : 0));
    if (logoPersona) dibujarLogo(18, y - 3);
    doc.text(nombre, margen, y);
    y += nombre.length * 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(persona.correo, margen, y);
    y += 5;
    if (persona.empresa) {
      doc.text(persona.empresa, margen, y);
      y += 5;
    }
    const cantidad = jornadas.length;
    doc.setFontSize(10);
    doc.text(cantidad === 1 ? "1 fitxatge" : `${cantidad} fitxatges`, margen, y);
    y += 6;
    cabeceraTabla();

    for (const jornada of jornadas) {
      if (y + 6 > limite) {
        nuevaPagina();
        cabeceraTabla();
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      const celdas = [textoCorto(jornada.fecha), jornada.inicio || "", jornada.fin || "", pausaDe(jornada)];
      columnas.forEach((columna, indice) => doc.text(String(celdas[indice]), columna.x, y));
      y += 6;
    }
    y += 6;
  }

  const total = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= total; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80);
    doc.text(`Pàgina ${pagina} de ${total}`, margen, 288);
    doc.setTextColor(0);
  }
  return doc;
}

export function descargarRegistroPdf(jsPDF, personas, opciones) {
  const doc = crearRegistroPdf(jsPDF, personas, opciones);
  doc.save(`registre-jornada-${opciones.hasta}.pdf`);
}
