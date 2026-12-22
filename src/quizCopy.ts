import type { LanguageCode } from './services/PreferencesService';

export interface QuizCopy {
  topicQuestion: string;
  topicOptions: [string, string, string, string];
  earlyQuestion: string;
  trueFalseOptions: [string, string];
  recommendationQuestion: string;
  recommendationOptions: [string, string, string, string];
  unavailableEvidence: string;
}

const english: QuizCopy = {
  topicQuestion: 'What is the main topic discussed in this video?',
  topicOptions: ['The subject discussed in this video', 'An unrelated subject', 'Another subject unrelated to the video', 'A completely different theme'],
  earlyQuestion: 'The video introduces its main topic early on.',
  trueFalseOptions: ['True', 'False'],
  recommendationQuestion: 'What does this video recommend viewers do?',
  recommendationOptions: ['Take the advice given in this video', 'Ignore the video advice', 'Act on random unrelated advice', 'Do nothing at all'],
  unavailableEvidence: 'The transcript for this video is unavailable, so the excerpt is unavailable.',
};

const spanish: QuizCopy = {
  topicQuestion: '¿Cuál es el tema principal de este video?',
  topicOptions: ['El tema tratado en este video', 'Un tema no relacionado', 'Otro tema no relacionado con el video', 'Un tema completamente diferente'],
  earlyQuestion: 'El video presenta su tema principal al principio.',
  trueFalseOptions: ['Verdadero', 'Falso'],
  recommendationQuestion: '¿Qué recomienda este video que hagan los espectadores?',
  recommendationOptions: ['Seguir el consejo del video', 'Ignorar el consejo del video', 'Hacer algo aleatorio no relacionado', 'No hacer nada'],
  unavailableEvidence: 'La transcripción de este video no está disponible, por lo que el extracto no está disponible.',
};

const french: QuizCopy = {
  topicQuestion: 'Quel est le sujet principal de cette vidéo ?',
  topicOptions: ['Le sujet abordé dans cette vidéo', 'Un sujet sans rapport', 'Un autre sujet sans rapport avec la vidéo', 'Un thème complètement différent'],
  earlyQuestion: 'La vidéo présente son sujet principal au début.',
  trueFalseOptions: ['Vrai', 'Faux'],
  recommendationQuestion: 'Que recommande cette vidéo aux spectateurs ?',
  recommendationOptions: ['Suivre le conseil de la vidéo', 'Ignorer le conseil de la vidéo', 'Faire quelque chose au hasard sans rapport', 'Ne rien faire du tout'],
  unavailableEvidence: 'La transcription de cette vidéo est indisponible, donc l’extrait l’est aussi.',
};

const german: QuizCopy = {
  topicQuestion: 'Was ist das Hauptthema dieses Videos?',
  topicOptions: ['Das in diesem Video behandelte Thema', 'Ein nicht verwandtes Thema', 'Ein anderes, nicht verwandtes Thema', 'Ein völlig anderes Thema'],
  earlyQuestion: 'Das Video stellt sein Hauptthema zu Beginn vor.',
  trueFalseOptions: ['Wahr', 'Falsch'],
  recommendationQuestion: 'Was empfiehlt dieses Video den Zuschauern?',
  recommendationOptions: ['Den Rat des Videos befolgen', 'Den Rat des Videos ignorieren', 'Etwas Willkürliches ohne Bezug zum Video tun', 'Gar nichts tun'],
  unavailableEvidence: 'Das Transkript dieses Videos ist nicht verfügbar, daher ist auch der Auszug nicht verfügbar.',
};

const hebrew: QuizCopy = {
  topicQuestion: 'מה הנושא המרכזי בסרטון הזה?',
  topicOptions: ['הנושא שנדון בסרטון', 'נושא לא קשור', 'נושא אחר שלא קשור לסרטון', 'נושא שונה לגמרי'],
  earlyQuestion: 'הסרטון מציג את הנושא המרכזי שלו בתחילתו.',
  trueFalseOptions: ['נכון', 'לא נכון'],
  recommendationQuestion: 'מה הסרטון ממליץ לצופים לעשות?',
  recommendationOptions: ['לעקוב אחר העצה בסרטון', 'להתעלם מהעצה בסרטון', 'לעשות משהו אקראי ולא קשור', 'לא לעשות דבר'],
  unavailableEvidence: 'השעתוק של סרטון זה אינו זמין, ולכן גם הקטע אינו זמין.',
};

const copies: Record<LanguageCode, QuizCopy> = {
  en: english,
  es: spanish,
  fr: french,
  de: german,
  he: hebrew,
};

export function getQuizCopy(language: LanguageCode): QuizCopy {
  return copies[language] ?? english;
}
