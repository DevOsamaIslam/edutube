import type { LanguageCode } from './services/PreferencesService';

export type InterfaceKey =
  | 'title' | 'description' | 'watchlist' | 'guestLimit' | 'emptyWatchlist'
  | 'openVideoOrChannel' | 'addPrompt' | 'alreadyAdded' | 'addChannel'
  | 'removeChannel' | 'remove' | 'limitReached' | 'openAi' | 'preferences'
  | 'quizLanguage' | 'interfaceLanguage' | 'preferencesDescription'
  | 'preferencesSaved' | 'preferencesError' | 'channelNotAvailable' | 'storageError'
  | 'remoteQuota' | 'quotaValue' | 'quotaUnavailable' | 'localAi' | 'localAiBadge'
  | 'darkMode' | 'lightMode' | 'tagline';

const english: Record<InterfaceKey, string> = {
  title: 'Edutube',
  tagline: 'learn while you watch',
  description: 'Autoplay is disabled on YouTube and the player overlays video questions.',
  watchlist: 'Watchlist',
  guestLimit: 'Guest watchlist · {count}/10 channels',
  emptyWatchlist: 'No channels added yet.',
  openVideoOrChannel: 'Open a YouTube video or channel page to add its channel.',
  addPrompt: 'Add {channel} to your watchlist?',
  alreadyAdded: '{channel} is already in your watchlist.',
  addChannel: 'Add to watchlist',
  removeChannel: 'Remove from watchlist',
  remove: 'Remove',
  limitReached: 'Guest limit reached (10 channels). Remove a channel to add another.',
  openAi: 'Open AI interface',
  preferences: 'Settings',
  quizLanguage: 'Quiz language',
  interfaceLanguage: 'Interface language',
  preferencesDescription: 'Choose quiz and interface languages, appearance, and AI options.',
  preferencesSaved: 'Settings saved.',
  preferencesError: 'Could not save settings. Please try again.',
  channelNotAvailable: 'Channel information is not available on this page.',
  storageError: 'Could not update the watchlist. Please try again.',
  remoteQuota: 'Remote AI quiz quota',
  quotaValue: 'quizzes remaining · resets {resetAt}',
  quotaUnavailable: 'Quota unavailable. Check your API key in Settings.',
  localAi: 'Local AI · no remote quota used',
  localAiBadge: 'Local AI',
  darkMode: 'Dark mode',
  lightMode: 'Light mode',
};

const spanish: Partial<Record<InterfaceKey, string>> = {
  description: 'El autoplay está desactivado en YouTube y el reproductor muestra preguntas.',
  watchlist: 'Lista de seguimiento',
  guestLimit: 'Lista de invitado · {count}/10 canales',
  emptyWatchlist: 'Aún no has añadido canales.',
  openVideoOrChannel: 'Abre un video o canal de YouTube para añadir su canal.',
  addPrompt: '¿Añadir {channel} a tu lista de seguimiento?',
  alreadyAdded: '{channel} ya está en tu lista de seguimiento.',
  addChannel: 'Añadir a la lista',
  removeChannel: 'Quitar de la lista',
  remove: 'Quitar',
  limitReached: 'Has alcanzado el límite de 10 canales. Quita uno para añadir otro.',
  openAi: 'Abrir interfaz de IA',
  preferences: 'Configuración',
  quizLanguage: 'Idioma del cuestionario',
  interfaceLanguage: 'Idioma de la interfaz',
  preferencesDescription: 'Elige el idioma de los cuestionarios y de la interfaz de la extensión.',
  preferencesSaved: 'Configuración guardada.',
  preferencesError: 'No se pudo guardar la configuración. Inténtalo de nuevo.',
  channelNotAvailable: 'No hay información del canal en esta página.',
  storageError: 'No se pudo actualizar la lista. Inténtalo de nuevo.',
};

const french: Partial<Record<InterfaceKey, string>> = {
  description: 'La lecture automatique est désactivée sur YouTube et le lecteur affiche des questions.',
  watchlist: 'Liste de suivi',
  guestLimit: 'Liste invité · {count}/10 chaînes',
  emptyWatchlist: 'Aucune chaîne ajoutée pour le moment.',
  openVideoOrChannel: 'Ouvrez une vidéo ou une chaîne YouTube pour ajouter sa chaîne.',
  addPrompt: 'Ajouter {channel} à votre liste de suivi ?',
  alreadyAdded: '{channel} est déjà dans votre liste de suivi.',
  addChannel: 'Ajouter à la liste',
  removeChannel: 'Retirer de la liste',
  remove: 'Retirer',
  limitReached: 'Limite de 10 chaînes atteinte. Retirez-en une pour en ajouter une autre.',
  openAi: 'Ouvrir l’interface IA',
  preferences: 'Paramètres',
  quizLanguage: 'Langue du questionnaire',
  interfaceLanguage: 'Langue de l’interface',
  preferencesDescription: 'Choisissez la langue des questionnaires et de l’interface de l’extension.',
  preferencesSaved: 'Paramètres enregistrés.',
  preferencesError: 'Impossible d’enregistrer les paramètres. Réessayez.',
  channelNotAvailable: 'Informations sur la chaîne indisponibles sur cette page.',
  storageError: 'Impossible de mettre à jour la liste. Réessayez.',
};

const german: Partial<Record<InterfaceKey, string>> = {
  description: 'Autoplay ist auf YouTube deaktiviert und der Player blendet Fragen ein.',
  watchlist: 'Merkliste',
  guestLimit: 'Gast-Merkliste · {count}/10 Kanäle',
  emptyWatchlist: 'Noch keine Kanäle hinzugefügt.',
  openVideoOrChannel: 'Öffne ein YouTube-Video oder einen Kanal, um dessen Kanal hinzuzufügen.',
  addPrompt: '{channel} zur Merkliste hinzufügen?',
  alreadyAdded: '{channel} ist bereits in deiner Merkliste.',
  addChannel: 'Zur Merkliste hinzufügen',
  removeChannel: 'Von der Merkliste entfernen',
  remove: 'Entfernen',
  limitReached: 'Gastlimit von 10 Kanälen erreicht. Entferne einen Kanal, um einen anderen hinzuzufügen.',
  openAi: 'KI-Oberfläche öffnen',
  preferences: 'Einstellungen',
  quizLanguage: 'Sprache der Quizfragen',
  interfaceLanguage: 'Sprache der Oberfläche',
  preferencesDescription: 'Wähle die Sprache für Quizfragen und die Erweiterungsoberfläche.',
  preferencesSaved: 'Einstellungen gespeichert.',
  preferencesError: 'Einstellungen konnten nicht gespeichert werden. Bitte erneut versuchen.',
  channelNotAvailable: 'Kanalinformationen sind auf dieser Seite nicht verfügbar.',
  storageError: 'Die Merkliste konnte nicht aktualisiert werden. Bitte erneut versuchen.',
};

const hebrew: Partial<Record<InterfaceKey, string>> = {
  description: 'ההפעלה האוטומטית ביוטיוב מושבתת והנגן מציג שאלות.',
  watchlist: 'רשימת מעקב',
  guestLimit: 'רשימת אורח · {count}/10 ערוצים',
  emptyWatchlist: 'עדיין לא נוספו ערוצים.',
  openVideoOrChannel: 'פתחו סרטון או ערוץ ביוטיוב כדי להוסיף את הערוץ.',
  addPrompt: 'להוסיף את {channel} לרשימת המעקב?',
  alreadyAdded: '{channel} כבר ברשימת המעקב שלכם.',
  addChannel: 'הוספה לרשימה',
  removeChannel: 'הסרה מהרשימה',
  remove: 'הסרה',
  limitReached: 'הגענו למגבלת 10 ערוצים לאורח. הסירו ערוץ כדי להוסיף אחר.',
  openAi: 'פתיחת ממשק הבינה המלאכותית',
  preferences: 'הגדרות',
  quizLanguage: 'שפת החידון',
  interfaceLanguage: 'שפת הממשק',
  preferencesDescription: 'בחרו את השפה לחידונים ולממשק התוסף.',
  preferencesSaved: 'ההגדרות נשמרו.',
  preferencesError: 'לא ניתן היה לשמור את ההגדרות. נסו שוב.',
  channelNotAvailable: 'מידע על הערוץ אינו זמין בדף זה.',
  storageError: 'לא ניתן היה לעדכן את הרשימה. נסו שוב.',
};

const dictionaries: Partial<Record<LanguageCode, Partial<Record<InterfaceKey, string>>>> = {
  en: english,
  es: spanish,
  fr: french,
  de: german,
  he: hebrew,
};

export function translate(language: LanguageCode, key: InterfaceKey): string {
  return dictionaries[language]?.[key] ?? english[key];
}

export function interpolate(
  language: LanguageCode,
  key: InterfaceKey,
  values: Record<string, string | number>,
): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    translate(language, key),
  );
}
