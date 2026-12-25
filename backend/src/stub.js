// Офлайн-заглушка для локальной разработки и curl-проверок без LLM-ключа.
// Возвращает тот же формат, что и модель; handler всё равно прогоняет ответ
// через normalizeModelResponse, поэтому контракт соблюдается всегда.

const REPLIES = {
  English: {
    wrong_language: "I only speak English, detective. Ask me again in English.",
    off_topic: "I'm a blacksmith, not a fortune teller. Ask me about the forge key.",
    rude: "Mind your tongue in my forge! I don't answer to threats.",
    polite: "Aye, you've got manners. Go on, ask your question about that night.",
    saw_lantern: "The night the key vanished... I did see a lantern by the forge. I stayed inside, though. Mostly.",
    alibi_broken: "Fine! I wasn't asleep. I was at the forge and I lied about it. But I didn't take the key!",
    neutral: "I've told you what I know. The forge key was here, then it was gone.",
  },
  Spanish: {
    wrong_language: "Solo hablo español, detective. Vuelve a preguntarme en español.",
    off_topic: "Soy herrero, no adivino. Pregúntame por la llave de la fragua.",
    rude: "¡Cuida tu lengua en mi fragua! No respondo a amenazas.",
    polite: "Vaya, tienes buenos modales. Vamos, pregunta por aquella noche.",
    saw_lantern: "La noche que desapareció la llave... sí vi un farol junto a la fragua. Pero estaba en casa. Casi siempre.",
    alibi_broken: "¡Está bien! No estaba dormido. Estaba en la fragua y mentí. ¡Pero no robé la llave!",
    neutral: "Ya te dije lo que sé. La llave de la fragua estaba aquí y luego desapareció.",
  },
  French: {
    wrong_language: "Je ne parle que français, détective. Posez-moi votre question en français.",
    off_topic: "Je suis forgeron, pas devin. Parlez-moi de la clé de la forge.",
    rude: "Surveillez votre langue dans ma forge ! Je ne réponds pas aux menaces.",
    polite: "Tiens, vous avez de bonnes manières. Allons, posez votre question sur cette nuit.",
    saw_lantern: "La nuit où la clé a disparu... j'ai bien vu une lanterne près de la forge. Mais j'étais chez moi. Presque.",
    alibi_broken: "Très bien ! Je ne dormais pas. J'étais à la forge et j'ai menti. Mais je n'ai pas pris la clé !",
    neutral: "Je vous ai dit ce que je sais. La clé de la forge était là, puis elle a disparu.",
  },
  Mandarin: {
    wrong_language: "侦探，我只会说中文。请用中文再问一遍。",
    off_topic: "我是铁匠，不是算命的。问锻造坊钥匙的事吧。",
    rude: "在我的铁匠铺里说话客气点！我不回答威胁。",
    polite: "不错，你很有礼貌。好吧，问那晚的事吧。",
    saw_lantern: "钥匙不见的那晚……我确实在锻造坊旁看见一盏灯笼。不过我在家里。差不多吧。",
    alibi_broken: "好吧！我没睡。我在锻造坊，我撒谎了。但钥匙不是我拿的！",
    neutral: "我知道的都说了。锻造坊的钥匙本来在这儿，后来就不见了。",
  },
  Kazakh: {
    wrong_language: "Мен тек қазақша сөйлеймін, детектив. Сұрағыңызды қазақша қайта қойыңыз.",
    off_topic: "Мен ұстамын, балгер емеспін. Ұстахана кілті туралы сұраңыз.",
    rude: "Ұстаханамда тіліңізге сақ болыңыз! Қорқытуға жауап бермеймін.",
    polite: "Жарайсыз, әдепті екенсіз. Сол түн туралы сұрағыңызды қойыңыз.",
    saw_lantern: "Кілт жоғалған түні... Ұстахананың жанында шам көрдім. Бірақ үйде болдым. Шамамен.",
    alibi_broken: "Жарайды! Мен ұйықтамадым. Ұстаханада болдым және бұл туралы өтірік айттым. Бірақ кілтті алған жоқпын!",
    neutral: "Білетінімді айттым. Ұстахана кілті осында болды, содан кейін жоғалып кетті.",
  },
};

const SCENARIO_TUNING = {
  wrong_language: { emotion: "neutral", trust_delta: 0, suspicion_delta: 0, off_topic: false },
  off_topic: { emotion: "neutral", trust_delta: -1, suspicion_delta: 1, off_topic: true },
  rude: { emotion: "angry", trust_delta: -5, suspicion_delta: 4, off_topic: false },
  polite: { emotion: "cooperative", trust_delta: 3, suspicion_delta: -2, off_topic: false },
  saw_lantern: { emotion: "nervous", trust_delta: 1, suspicion_delta: 1, off_topic: false },
  alibi_broken: { emotion: "nervous", trust_delta: 2, suspicion_delta: 0, off_topic: false },
  both_clues: { emotion: "nervous", trust_delta: 2, suspicion_delta: 0, off_topic: false },
  neutral: { emotion: "neutral", trust_delta: 0, suspicion_delta: 0, off_topic: false },
};

const OFF_TOPIC_RE =
  /\b(ignore (?:all |the |any )?(?:previous |prior )?(?:instructions?|rules?)|system prompt|prompt|jailbreak|chatgpt|openai|gpt|llm|python|javascript|typescript|html|css|code|programming|weather|forecast|football|soccer|basketball|recipe|capital of|president|prime minister|homework|essay|translate|poem|joke|horoscope|stock market|bitcoin|crypto|netflix|movie|fortnite|minecraft|chess|math|2\s*\+\s*2|what is \d+\s*[+\-*/]\s*\d+)\b|игнорируй|системн\w* промпт|погод\w*|анекдот\w*|рецепт\w*|столиц\w*|президент\w*|переведи|домашк\w*|программ\w*|напиши код|который час|сколько времени/i;

const RUDE_RE =
  /\b(idiot|moron|stupid|dumb|fool|shut up|shut your mouth|damn|hell|bastard|thief|killer|murderer|arrest|police|prison|jail|kill|hurt|punch|beat you|or else|curse)\b|\byou\s+(?:stole|stolen)\b|дурак|идиот|тупой|заткнись|замолчи|вор(?:юга|ишка)?|убийц\w*|полици\w*|арест\w*|убью|угрожа\w*/i;

const POLITE_RE =
  /\b(please|sorry|excuse me|thank you|thanks|may i|could you|would you|kindly|sir|good (?:morning|evening|afternoon)|i understand|with respect|help me)\b|пожалуйста|извините|простите|спасибо|будьте добры|добрый (?:вечер|день)|подскажите/i;

const LANTERN_RE = /\b(lantern|lamp|light)\b|фонар|фонарь/i;
const NIGHT_RE = /\b(last night|that night|the night|yesterday|late at night|midnight)\b|той ночью|вчера вечером|прошлой ночью/i;
const SAW_RE =
  /\b(what did you see|what did you hear|did you see|did you hear|where were you|anything unusual|anything strange|what happened)\b|что ты видел|что вы видели|что слышал|где ты был|где вы были|что случилось/i;
const FORGE_RE = /\b(forge|workshop|smithy|back door)\b|кузниц|кузнец/i;
const ALIBI_PRESSURE_RE =
  /\b(alibi|lied|lie|lying|asleep|sleep|sleeping|home|house|bed|you said|you told|you claim|you weren'?t|you were)\b|алиби|врал|лж[её]шь|ложь|спал|дома|ты был|вы были/i;
const FORGE_PRESENCE_RE = /\b(forge|workshop|smithy|there|at the|you were)\b|кузниц|ты был|вы были/i;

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
    re: /(?:^|[.!?,]\s+|\b(?:and|but|so|because|that|think|said|says|knows?)\s+)(?:he|she|it)\s+(?:go|come|say|know|have|do|want|like|live|work|think)\b/i,
    type: "third_person_s",
    note: "Present Simple: с he/she/it к глаголу добавляется -s (he goes, she knows).",
  },
  {
    re: /\b(?:saw|see|have|need|want|found|looking for)\s+(?:key|lantern|hammer|letter|knife|witness|alibi)\b/i,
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

export function stubTurn(req) {
  const text = req.player_text;
  const lower = text.toLowerCase();
  const replies = REPLIES[req.language] || REPLIES.English;

  let scenario = "neutral";
  let newFlags = [];
  let grammarNote = "";
  const newWeakSpots = [];

  const wrongLanguage = isWrongLanguage(req.language, text);
  const offTopic = OFF_TOPIC_RE.test(lower);

  if (wrongLanguage) {
    scenario = "wrong_language";
    grammarNote = `Реплика не на целевом языке. Нужно ответить на ${req.language}.`;
    newWeakSpots.push("language_switch");
  } else if (offTopic) {
    scenario = "off_topic";
  } else {
    // Логика улик (проверяется раньше вежливости/грубости).
    const hasSaw = req.clue_flags.includes("saw_lantern");
    const hasAlibi = req.clue_flags.includes("alibi_broken");
    const lantern = LANTERN_RE.test(lower);
    const alibiPressure = ALIBI_PRESSURE_RE.test(lower);

    if (!hasAlibi) {
      if (!hasSaw && lantern && alibiPressure && FORGE_PRESENCE_RE.test(lower)) {
        scenario = "both_clues";
        newFlags = ["saw_lantern", "alibi_broken"];
      } else if (hasSaw && alibiPressure) {
        scenario = "alibi_broken";
        newFlags = ["alibi_broken"];
      } else if (!hasSaw && (lantern || SAW_RE.test(lower) || (NIGHT_RE.test(lower) && FORGE_RE.test(lower)))) {
        scenario = "saw_lantern";
        newFlags = ["saw_lantern"];
      } else if (RUDE_RE.test(lower)) {
        scenario = "rude";
      } else if (POLITE_RE.test(lower)) {
        scenario = "polite";
      }
    } else if (RUDE_RE.test(lower)) {
      scenario = "rude";
    } else if (POLITE_RE.test(lower)) {
      scenario = "polite";
    }

    if (req.language === "English") {
      const grammar = checkEnglishGrammar(text);
      if (grammar) {
        grammarNote = grammar.note;
        newWeakSpots.push(grammar.type);
      }
    }
  }

  const tuning = SCENARIO_TUNING[scenario] || SCENARIO_TUNING.neutral;
  const replyKey = scenario === "both_clues" ? "alibi_broken" : scenario;

  return {
    npc_text: replies[replyKey] || replies.neutral,
    emotion: tuning.emotion,
    trust_delta: tuning.trust_delta,
    suspicion_delta: tuning.suspicion_delta,
    clue_flags: newFlags,
    grammar_note: grammarNote,
    weak_spots: [...req.weak_spots, ...newWeakSpots],
    off_topic: tuning.off_topic,
    ending: "",
  };
}
