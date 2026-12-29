// The words the cookie banner, the footer control and the cookie notice use. English
// and Spanish share one shape, chosen by the site's LANGUAGE, so a client's site keeps
// its language and the labels stay the ones the cookie standard names.
export interface CookieTexts {
  readonly bannerTitle: string;
  readonly bannerIntro: (site: string, purposes: string, thirdParties: string) => string;
  readonly thirdParties: (providers: string) => string;
  readonly noThirdParties: string;
  readonly acceptAll: string;
  readonly onlyNecessary: string;
  readonly configure: string;
  readonly save: string;
  readonly settings: string;
  readonly cookiesLink: string;
  readonly configureLegend: string;
  readonly cookieNoticeTitle: string;
  readonly cookieNoticeDescription: (site: string) => string;
  readonly necessaryHeading: string;
  readonly purposesHeading: string;
  readonly noOptional: string;
  readonly noStorage: string;
  readonly embedsHeading: string;
  readonly embedNotice: (provider: string) => string;
  readonly loadMap: string;
  readonly loadVideo: string;
  readonly tableName: string;
  readonly tableProvider: string;
  readonly tablePurpose: string;
  readonly tableDuration: string;
  readonly changeChoice: string;
  readonly manageSettings: string;
}

const EN: CookieTexts = {
  bannerTitle: "Cookies",
  bannerIntro: (site, purposes, thirdParties) =>
    `${site} uses optional storage for ${purposes}. ${thirdParties} You can accept all, keep only the necessary ones, or configure them.`,
  thirdParties: (providers) => `Third parties: ${providers}.`,
  noThirdParties: "No other company is involved.",
  acceptAll: "Accept all",
  onlyNecessary: "Only necessary",
  configure: "Configure",
  save: "Save",
  settings: "Cookie settings",
  cookiesLink: "Cookies",
  configureLegend: "Choose optional purposes",
  cookieNoticeTitle: "Cookie notice",
  cookieNoticeDescription: (site) => `What ${site} keeps in your browser, who receives it and for how long.`,
  necessaryHeading: "Necessary",
  purposesHeading: "Optional purposes",
  noOptional: "This website sets no optional cookies and stores nothing optional in your browser.",
  noStorage: "This website keeps nothing in your browser.",
  embedsHeading: "Maps and videos from other companies",
  embedNotice: (provider) => `This content comes from ${provider} and loads only when you press the button.`,
  loadMap: "Load map",
  loadVideo: "Load video",
  tableName: "Name",
  tableProvider: "Who",
  tablePurpose: "What for",
  tableDuration: "How long",
  changeChoice: "You can change your choice at any time from Cookie settings in the footer.",
  manageSettings: "Change cookie settings",
};

const ES: CookieTexts = {
  bannerTitle: "Cookies",
  bannerIntro: (site, purposes, thirdParties) =>
    `${site} usa almacenamiento opcional para ${purposes}. ${thirdParties} Puedes aceptarlas todas, quedarte solo con las necesarias o configurarlas.`,
  thirdParties: (providers) => `Terceros: ${providers}.`,
  noThirdParties: "No interviene ninguna otra empresa.",
  acceptAll: "Aceptar todo",
  onlyNecessary: "Solo las necesarias",
  configure: "Configurar",
  save: "Guardar",
  settings: "Configuración de cookies",
  cookiesLink: "Cookies",
  configureLegend: "Elige fines opcionales",
  cookieNoticeTitle: "Política de cookies",
  cookieNoticeDescription: (site) => `Qué guarda ${site} en tu navegador, quién lo recibe y durante cuánto tiempo.`,
  necessaryHeading: "Necesarias",
  purposesHeading: "Fines opcionales",
  noOptional: "Esta web no usa cookies opcionales ni guarda nada opcional en tu navegador.",
  noStorage: "Esta web no guarda nada en tu navegador.",
  embedsHeading: "Mapas y vídeos de otras empresas",
  embedNotice: (provider) => `Este contenido proviene de ${provider} y solo se carga cuando pulsas el botón.`,
  loadMap: "Cargar mapa",
  loadVideo: "Cargar vídeo",
  tableName: "Nombre",
  tableProvider: "Quién",
  tablePurpose: "Para qué",
  tableDuration: "Cuánto tiempo",
  changeChoice: "Puedes cambiar tu elección en cualquier momento desde Configuración de cookies en el pie de página.",
  manageSettings: "Cambiar configuración de cookies",
};

export function cookieTexts(language: string): CookieTexts {
  return language.toLowerCase().startsWith("es") ? ES : EN;
}
