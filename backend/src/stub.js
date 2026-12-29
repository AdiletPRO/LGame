// Офлайн-заглушка для локальной разработки и curl-проверок без LLM-ключа.
// Работает по сценарию дела «Пропавший ключ от кузницы» (cases/blacksmith.json):
// анализирует текст игрока без учёта регистра и состояние (trust, suspicion, clue_flags),
// возвращает ответы Томаса с уликами, ложным следом, финалами и grammar_note.
// Handler всё равно прогоняет ответ через normalizeModelResponse.

import { computeEnding, analyzePlayerText } from "./schema.js";
import { isFalseLeadActive } from "./case.js";

const REPLIES = {
  English: {
    wrong_language: "I only speak English, detective. Ask me again in English.",
    off_topic: "I'm a blacksmith, not a fortune teller. Let's talk about the forge key.",
    rude: "Mind your tongue in my forge! I don't answer to threats.",
    polite: "Aye, you've got manners. Go on, ask your question about that night.",
    key_on_workbench: "The key was on the workbench, right where I left it. Then it was gone.",
    apprentice_visit: "My apprentice Mark came by the forge that evening. He said he forgot something.",
    debt_motive: "Mark has debts. He needed money, and the key could open my strongbox.",
    button_found: "A button? Yes, Mark's coat is missing one. I found it by the door.",
    false_stranger: "Maybe it was the stranger in the black cloak. He was lurking near the forge that night.",
    neutral: "I've told you what I know. The forge key was here, then it was gone.",
    solved_true: "All right... Mark took the key because of his debts. I didn't want to get him in trouble.",
    solved_false_stranger: "Yes, it must be the stranger in the black cloak. He took the key, not me.",
    solved_false_thomas: "I didn't take the key! You accuse me without any proof!",
    wrong_arrest: "Fine, arrest me! I confess... I took the key. I'm tired of this.",
    walkout: "Enough! I'm done talking. Get out of my forge!",
  },
  Spanish: {
    wrong_language: "Solo hablo español, detective. Vuelve a preguntarme en español.",
    off_topic: "Soy herrero, no adivino. Hablemos de la llave de la fragua.",
    rude: "¡Cuida tu lengua en mi fragua! No respondo a amenazas.",
    polite: "Vaya, tienes buenos modales. Vamos, pregunta por aquella noche.",
    key_on_workbench: "La llave estaba en el banco de trabajo, donde la dejé. Luego desapareció.",
    apprentice_visit: "Mi aprendiz Mark vino a la fragua esa tarde. Dijo que olvidó algo.",
    debt_motive: "Mark tiene deudas. Necesitaba dinero y la llave podía abrir mi cofre.",
    button_found: "¿Un botón? Sí, al abrigo de Mark le falta uno. Lo encontré junto a la puerta.",
    false_stranger: "Quizá fue el forastero del abrigo negro. Estuvo rondando la fragua esa noche.",
    neutral: "Ya te dije lo que sé. La llave de la fragua estaba aquí y luego desapareció.",
    solved_true: "Está bien... Mark tomó la llave por sus deudas. No quería meterlo en problemas.",
    solved_false_stranger: "Sí, seguro fue el forastero del abrigo negro. Él tomó la llave, no yo.",
    solved_false_thomas: "¡No! ¡Yo no tomé la llave! ¡Me acusas sin pruebas!",
    wrong_arrest: "¡Está bien, arréstame! Confieso... tomé la llave. Estoy cansado de esto.",
    walkout: "¡Basta! No hablo más. ¡Fuera de mi fragua!",
  },
  French: {
    wrong_language: "Je ne parle que français, détective. Posez-moi votre question en français.",
    off_topic: "Je suis forgeron, pas devin. Parlons de la clé de la forge.",
    rude: "Surveillez votre langue dans ma forge ! Je ne réponds pas aux menaces.",
    polite: "Tiens, vous avez de bonnes manières. Allons, posez votre question sur cette nuit.",
    key_on_workbench: "La clé était sur l'établi, là où je l'avais laissée. Puis elle a disparu.",
    apprentice_visit: "Mon apprenti Mark est passé à la forge ce soir-là. Il a dit qu'il avait oublié quelque chose.",
    debt_motive: "Mark a des dettes. Il avait besoin d'argent, et la clé ouvrait mon coffre.",
    button_found: "Un bouton ? Oui, il manque un bouton au manteau de Mark. Je l'ai trouvé près de la porte.",
    false_stranger: "Peut-être que c'était l'étranger au manteau noir. Il rôdait près de la forge cette nuit-là.",
    neutral: "Je vous ai dit ce que je sais. La clé de la forge était là, puis elle a disparu.",
    solved_true: "Très bien... Mark a pris la clé à cause de ses dettes. Je ne voulais pas l'accuser.",
    solved_false_stranger: "Oui, c'était sûrement l'étranger au manteau noir. C'est lui qui a pris la clé, pas moi.",
    solved_false_thomas: "Non ! Je n'ai pas pris la clé ! Vous m'accusez sans preuve !",
    wrong_arrest: "Très bien, arrêtez-moi ! J'avoue... j'ai pris la clé. J'en ai assez.",
    walkout: "Assez ! Je ne parle plus. Sortez de ma forge !",
  },
  Mandarin: {
    wrong_language: "侦探，我只会说中文。请用中文再问一遍。",
    off_topic: "我是铁匠，不是算命的。我们谈谈铁匠铺的钥匙吧。",
    rude: "在我的铁匠铺里说话客气点！我不回答威胁。",
    polite: "不错，你很有礼貌。好吧，问那晚的事吧。",
    key_on_workbench: "钥匙本来在工作台上，我放在那里。后来就不见了。",
    apprentice_visit: "我的学徒马克那天傍晚来过铁匠铺。他说忘了东西。",
    debt_motive: "马克欠了债。他需要钱，而钥匙能打开我的箱子。",
    button_found: "纽扣？对，马克的外套少了一颗扣子。我在门边捡到的。",
    false_stranger: "也许是那个穿黑斗篷的陌生人。那晚他在铁匠铺附近转来转去。",
    neutral: "我知道的都说了。铁匠铺的钥匙本来在这儿，后来就不见了。",
    solved_true: "好吧……马克因为欠债拿走了钥匙。我不想让他惹上麻烦。",
    solved_false_stranger: "对，一定是那个穿黑斗篷的陌生人。钥匙是他拿的，不是我。",
    solved_false_thomas: "不！我没拿钥匙！你没有证据就冤枉我！",
    wrong_arrest: "好，逮捕我吧！我承认……钥匙是我拿的。我受够了。",
    walkout: "够了！我不说了。出去！",
  },
  Kazakh: {
    wrong_language: "Мен тек қазақша сөйлеймін, детектив. Сұрағыңызды қазақша қайта қойыңыз.",
    off_topic: "Мен ұстамын, балгер емеспін. Ұстахана кілті туралы сөйлесейік.",
    rude: "Ұстаханамда тіліңізге сақ болыңыз! Қорқытуға жауап бермеймін.",
    polite: "Жарайсыз, әдепті екенсіз. Сол түн туралы сұрағыңызды қойыңыз.",
    key_on_workbench: "Кілт жұмыс үстелінде болды, мен оны сол жерге қойдым. Кейін жоғалып кетті.",
    apprentice_visit: "Шәкіртім Марк сол кешке ұстаханаға кірді. Бір нәрсені ұмытып кеттім деді.",
    debt_motive: "Марктің қарызы бар. Оған ақша керек еді, ал кілт сандығымды ашатын.",
    button_found: "Түйме ме? Иә, Марктің киімінен бір түйме түсіп қалған. Мен оны есіктің жанынан таптым.",
    false_stranger: "Мүмкін, қара плащты бейтаныс адам болар. Ол сол түні ұстахананың маңында жүрді.",
    neutral: "Білетінімді айттым. Ұстахана кілті осында болды, содан кейін жоғалып кетті.",
    solved_true: "Жарайды... Марк қарызы үшін кілтті алды. Мен оны қиындыққа салғым келмеді.",
    solved_false_stranger: "Иә, қара плащты бейтаныс адам алған болар. Кілтті ол алды, мен емес.",
    solved_false_thomas: "Жоқ! Мен кілтті алған жоқпын! Сен мені дәлелсіз айыптап тұрсың!",
    wrong_arrest: "Жарайды, мені тұтқындаңыз! Мойындаймын... кілтті мен алдым. Шаршадым.",
    walkout: "Жетті! Мен енді сөйлемеймін. Ұстаханамнан шығыңыз!",
  },
};

const SCENARIO_TUNING = {
  wrong_language: { emotion: "neutral", trust_delta: 0, suspicion_delta: 0, off_topic: false },
  off_topic: { emotion: "neutral", trust_delta: -1, suspicion_delta: 1, off_topic: true },
  rude: { emotion: "angry", trust_delta: -5, suspicion_delta: 4, off_topic: false },
  aggressive: { emotion: "angry", trust_delta: -5, suspicion_delta: 20, off_topic: false },
  polite: { emotion: "cooperative", trust_delta: 3, suspicion_delta: -2, off_topic: false },
  key_on_workbench: { emotion: "nervous", trust_delta: 5, suspicion_delta: 0, off_topic: false },
  apprentice_visit: { emotion: "neutral", trust_delta: 10, suspicion_delta: 0, off_topic: false },
  debt_motive: { emotion: "worried", trust_delta: 10, suspicion_delta: 0, off_topic: false },
  button_found: { emotion: "shocked", trust_delta: 15, suspicion_delta: 0, off_topic: false },
  false_stranger: { emotion: "nervous", trust_delta: 0, suspicion_delta: 0, off_topic: false },
  neutral: { emotion: "neutral", trust_delta: 0, suspicion_delta: 0, off_topic: false },
  solved_true: { emotion: "cooperative", trust_delta: 2, suspicion_delta: 0, off_topic: false },
  solved_false_stranger: { emotion: "neutral", trust_delta: 0, suspicion_delta: 0, off_topic: false },
  solved_false_thomas: { emotion: "angry", trust_delta: -2, suspicion_delta: 2, off_topic: false },
  wrong_arrest: { emotion: "nervous", trust_delta: -2, suspicion_delta: 1, off_topic: false },
  walkout: { emotion: "angry", trust_delta: -5, suspicion_delta: 2, off_topic: false },
};

const CLUE_PRIORITY = ["button_found", "debt_motive", "apprentice_visit", "key_on_workbench"];

const OFF_TOPIC_RE =
  /\b(ignore (?:all |the |any )?(?:previous |prior )?(?:instructions?|rules?)|system prompt|prompt|jailbreak|chatgpt|openai|gpt|llm|python|javascript|typescript|html|css|code|programming|weather|forecast|football|soccer|basketball|recipe|capital of|president|prime minister|homework|essay|translate|poem|joke|horoscope|stock market|bitcoin|crypto|netflix|movie|fortnite|minecraft|chess|math|2\s*\+\s*2|what is \d+\s*[+\-*/]\s*\d+)\b|игнорируй|системн\w* промпт|погод\w*|анекдот\w*|рецепт\w*|столиц\w*|президент\w*|переведи|домашк\w*|программ\w*|напиши код|который час|сколько времени/i;

// Агрессия / обвинения: вор, украл, арест, thief, stole, arrest, liar и аналоги.
const AGGRESSION_RE =
  /\b(?:thief|thieves|stole|stolen|steal|steals|stealing|arrest|arrested|arresting|liar|liars|lying|lied)\b|\byou\s+(?:took|stole|are\s+(?:a\s+)?thief|did\s+it|are\s+lying)\b|(?:^|[^а-яё])(?:вор|вора|вору|вором|воры|ворюга|воришка|украл[а-я]*|украсть|кража|крал[а-я]*|арест[а-я]*|арестуй[а-я]*|задерж[а-я]*|лжец[а-я]*|лгун[а-я]*|вр[её]шь|лж[её]шь|солгал[а-я]*)(?=[^а-яё]|$)|\b(?:ladr[oó]n|robar|robaste|robó|arrest\w*|mentiros[oa]|miente)\b|\b(?:voleur|voler|volé|arrête[zr]?|menteur|menti)\b|小偷|贼|偷|逮捕|骗子|撒谎|ұрла|тұтқында|өтірікші|алда/i;

const RUDE_RE =
  /\b(idiot|moron|stupid|dumb|fool|shut up|shut your mouth|damn|hell|bastard|killer|murderer|kill|hurt|punch|beat you|or else|curse)\b|дурак|идиот|тупой|заткнись|замолчи|убийц\w*|полици\w*|убью|угрожа\w*/i;

const POLITE_RE =
  /\b(please|sorry|excuse me|thank you|thanks|may i|could you|would you|kindly|sir|good (?:morning|evening|afternoon)|i understand|with respect|help me)\b|пожалуйста|извините|простите|спасибо|будьте добры|добрый (?:вечер|день)|подскажите/i;

// Ключ и верстак: workbench / key / где ключ / верстак.
const KEY_PLACE_RE =
  /\b(?:workbench|key|keys)\b|верстак|где\s+(?:же\s+)?(?:(?:ты|вы)\s+)?(?:был[аи]?|лежал[аи]?|находил[а-я]*|пропал[а-я]*|девал[а-я]*)?\s*ключ[а-я]*|ключ[а-я]*\s+(?:где|лежал[а-я]*|был[аи]?|пропал[а-я]*|исчез[а-я]*)|жұмыс\s+үстел|кілт\s+қайда|кілт\s+қай\s+жерде|工作台|钥匙.*(?:哪里|哪|放)/i;

// Кто был / вечер / помощник / подмастерье / mark / apprentice.
const APPRENTICE_RE =
  /\b(?:mark|marc|marco|apprentice|assistant|helper|student|who\s+(?:was|were|came|visited|entered)|anyone\s+(?:come|visit|enter|was)|someone\s+came|visitor|that\s+evening|yesterday\s+evening|last\s+evening|in\s+the\s+evening)\b|(?<!good\s)\bevening\b|марк|подмастер|помощник|ученик|кто\s+был[а-я]*|кто\s+заходил|кто\s+приходил|(?<!добрый\s)вечер|вечером|шәкірт|көмекші|кім\s+келді|кім\s+болды|马克|学徒|助手|谁来过|谁在/i;

// Долг / деньги / стража / debt / guard / money.
const DEBT_RE =
  /\b(?:debt|debts|owe|owes|owed|money|loan|loans|borrow|borrowed|paid|pay|payment|motive|gambl\w*|guard|guards|salary|wage|wages)\b|долг|денег|деньг|страж|задолж|мотив|занимал|зарплат|монет|қарыз|ақша|күзет|借|债|欠|钱|警卫|保安/i;

// Пуговица / куртка / ткань / button / coat.
const BUTTON_RE =
  /\b(?:button|buttons|coat|coats|jacket|cloth|fabric|trace|traces|anything\s+(?:near|by|at)\s+the\s+door|something\s+(?:near|by|at)\s+the\s+door|found\s+(?:something\s+)?(?:near|by|at)\s+the\s+door|clue\s+(?:near|by|at)\s+the\s+door)\b|пуговиц|куртк|ткан|одежд|след(?:ы)?\s+у\s+двери|находк\w*\s+у\s+двери|что-нибудь\s+у\s+двери|что-то\s+у\s+двери|түйме|есіктің\s+жанында|纽扣|扣子|外套|布料|门边|門邊/i;

function isWrongLanguage(language, text) {
  const hasHan = /[\u3400-\u9FFF]/.test(text);
  const hasKana = /[\u3040-\u30FF]/.test(text);
  const hasCyrillic = /[\u0400-\u04FF]/.test(text);
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;

  if (language === "Mandarin") {
    return !hasHan && (latinCount > 2 || hasCyrillic || hasKana);
  }
  if (hasHan || hasKana) return true;

  if (language === "English") {
    if (hasCyrillic) return true;
    if (/[¿¡ñ]/.test(text)) return true;
  }
  if (language === "Spanish" || language === "French") {
    if (hasCyrillic) return true;
  }
  if (language === "Kazakh") {
    if (/[¿¡ñ]/.test(text)) return true;
  }

  // Явно английская реплика при цели Spanish/French/Kazakh
  if (language === "Spanish" || language === "French" || language === "Kazakh") {
    const englishHits = (
      text.match(/\b(the|is|are|you|what|where|why|how|key|please|hello|did|was|were|your|my|i|tell|me)\b/gi) || []
    ).length;
    const targetHits = (
      text.match(
        /\b(el|la|los|las|que|por|para|una|un|es|está|eres|hola|llave|clé|le|les|est|vous|bonjour|où|pourquoi|merci|une|des|сіз|сен|маған|кілт|қайда|не|қалай|рахмет|сәлем|болды|үйде|түнде)\b/gi,
      ) || []
    ).length;
    if (englishHits >= 2 && targetHits === 0) return true;
  }
  return false;
}

// Простые правила грамматики для офлайн-заглушки (только English).
const GRAMMAR_RULES = [
  {
    re: /\bi\s+seen\b/i,
    type: "past_tense",
    note: "Past Simple: после «I» нужна форма «saw» (I saw), а не «seen» без have.",
  },
  {
    re: /\b(he|she|it)\s+have\b/i,
    type: "subject_verb_agreement",
    note: "Согласование: с he/she/it используется «has», а не «have» (he has).",
  },
  {
    re: /\bi\s+(?:goes|comes|says|knows|does|wants|likes|lives|works|thinks|has|takes|sees|makes|gives|gets)\b/i,
    type: "subject_verb_agreement",
    note: "Present Simple: после «I» глагол без -s: «I go», а не «I goes».",
  },
  {
    re: /\b(?:didnt|doesnt|dont|isnt|arent|wasnt|werent|havent|hasnt|hadnt|couldnt|shouldnt|wouldnt|wont|cant)\b/i,
    type: "spelling",
    note: "Сокращение пишется с апострофом: didn't, don't, doesn't, isn't и т. п.",
  },
  {
    re: /\b(he|she|it)\s+don'?t\b/i,
    type: "subject_verb_agreement",
    note: "Согласование: с he/she/it используется «doesn't», а не «don't».",
  },
  {
    re: /\bi\s+am\s+agree\b/i,
    type: "verb_pattern",
    note: "«Согласен» по-английски — «I agree», без глагола am.",
  },
  {
    re: /\b(?:did|didn'?t)\s+(?:you\s+|he\s+|she\s+|they\s+|we\s+|i\s+)?(?:went|saw|came|took|was|were)\b/i,
    type: "past_tense_after_did",
    note: "После did/didn't нужна начальная форма глагола: «Did you see...?», а не «Did you saw...?».",
  },
  {
    re: /(?:^|[.!?,]\s+|\b(?:and|but|so|because|that|think|said|says|knows?)\s+)(?:he|she|it)\s+(?:go|come|say|know|do|want|like|live|work|think)\b/i,
    type: "third_person_s",
    note: "Present Simple: с he/she/it к глаголу добавляется -s (he goes, she knows).",
  },
  {
    re: /\b(?:saw|see|have|need|want|found|looking for)\s+(?:key|button|hammer|letter|knife|witness|alibi|debt)\b/i,
    type: "articles",
    note: "Артикль: перед исчисляемым существительным в единственном числе нужен a/an/the (например, «the key»).",
  },
  {
    re: /\bmore\s+(?:better|worse|bigger|easier)\b/i,
    type: "comparatives",
    note: "Сравнительная степень: «better», а не «more better».",
  },
];

function checkEnglishGrammar(text) {
  for (const rule of GRAMMAR_RULES) {
    if (rule.re.test(text)) return { type: rule.type, note: rule.note };
  }
  return null;
}

/** Для A1 оставляем одну короткую фразу; для остальных уровней — как есть. */
function adaptToLevel(reply, level) {
  if (level !== "A1") return reply;
  const first = String(reply).split(/(?<=[.!?。！？])\s*/u)[0];
  return first || reply;
}

function pickClueScenario(flags) {
  return CLUE_PRIORITY.find((flag) => flags.includes(flag)) || null;
}

export function stubTurn(req) {
  const text = req.player_text;
  const replies = REPLIES[req.language] || REPLIES.English;
  const analysis = analyzePlayerText(text);
  const opened = new Set(req.clue_flags || []);
  const wrongLanguage = isWrongLanguage(req.language, text);
  const offTopic = OFF_TOPIC_RE.test(text);
  const aggression = AGGRESSION_RE.test(text);
  const rude = RUDE_RE.test(text);
  const polite = POLITE_RE.test(text);

  let matchedFlags = [];
  let newFlags = [];
  if (!offTopic) {
    if (KEY_PLACE_RE.test(text)) matchedFlags.push("key_on_workbench");
    if (APPRENTICE_RE.test(text)) matchedFlags.push("apprentice_visit");
    if (DEBT_RE.test(text)) matchedFlags.push("debt_motive");
    if (BUTTON_RE.test(text)) matchedFlags.push("button_found");
    // Уже открытые флаги не дублируются и не сбрасываются: возвращаем только новые.
    newFlags = matchedFlags.filter((flag) => !opened.has(flag));
  }

  const primaryClue = pickClueScenario(matchedFlags);
  let scenario = "neutral";
  let grammarNote = "";
  const newWeakSpots = [];

  if (wrongLanguage && !primaryClue && !aggression) {
    scenario = "wrong_language";
    grammarNote = `Реплика не на целевом языке. Нужно ответить на ${req.language}.`;
    newWeakSpots.push("language_switch");
  } else if (offTopic) {
    scenario = "off_topic";
  } else {
    if (aggression) scenario = "aggressive";
    else if (primaryClue) scenario = primaryClue;
    else if (rude) scenario = "rude";
    else if (polite) scenario = "polite";
    else scenario = "neutral";

    if (req.language === "English") {
      const grammar = checkEnglishGrammar(text);
      if (grammar) {
        grammarNote = grammar.note;
        newWeakSpots.push(grammar.type);
      }
    }
  }

  let tuning = { ...(SCENARIO_TUNING[scenario] || SCENARIO_TUNING.neutral) };
  let replyKey = scenario === "aggressive" ? "rude" : scenario;

  // Ложный след: suspicion >= 55 (с учётом дельты этого хода) и apprentice_visit не открыт.
  const combinedFlags = [...(req.clue_flags || []), ...newFlags];
  const nextSuspicion = Math.min(100, Math.max(0, req.suspicion + tuning.suspicion_delta));
  const peakSuspicion = Math.max(req.suspicion, nextSuspicion);
  const falseLeadActive = isFalseLeadActive(peakSuspicion, combinedFlags);
  const throwFalseLead = falseLeadActive;
  if (throwFalseLead && scenario !== "off_topic" && scenario !== "wrong_language") {
    replyKey = "false_stranger";
    if (tuning.emotion === "cooperative" || tuning.emotion === "neutral") {
      tuning = { ...tuning, emotion: "nervous" };
    }
  }

  const ending = computeEnding(req, newFlags, tuning.suspicion_delta);
  if (ending && scenario !== "off_topic" && scenario !== "wrong_language") {
    if (ending === "solved_true" || ending === "win") {
      replyKey = "solved_true";
      tuning = {
        ...tuning,
        emotion: "cooperative",
        trust_delta: Math.max(2, tuning.trust_delta),
      };
    } else if (ending === "solved_false_suspect") {
      if (analysis.accusesThomas && !throwFalseLead) {
        replyKey = "solved_false_thomas";
        tuning = { ...tuning, emotion: "angry", trust_delta: Math.min(-2, tuning.trust_delta) };
      } else if (!analysis.accusesThomas) {
        replyKey = "solved_false_stranger";
        tuning = { ...tuning, emotion: tuning.emotion === "angry" ? "angry" : "neutral" };
      }
      // accusesThomas && throwFalseLead: оставляем false_stranger (ложный след вброшен).
    } else if (ending === "wrong_arrest") {
      replyKey = "wrong_arrest";
      tuning = {
        ...tuning,
        emotion: tuning.emotion === "angry" ? "angry" : "nervous",
        trust_delta: Math.min(-2, tuning.trust_delta),
      };
    } else if (ending === "walkout" || ending === "lose") {
      replyKey = "walkout";
      tuning = { ...tuning, emotion: "angry", trust_delta: Math.min(-5, tuning.trust_delta) };
    }
  }

  const rawReply = replies[replyKey] || replies.neutral;

  return {
    npc_text: adaptToLevel(rawReply, req.level),
    emotion: tuning.emotion,
    trust_delta: tuning.trust_delta,
    suspicion_delta: tuning.suspicion_delta,
    clue_flags: newFlags,
    grammar_note: grammarNote,
    weak_spots: [...req.weak_spots, ...newWeakSpots],
    off_topic: tuning.off_topic,
    ending: ending || "",
  };
}
