const GREETING_TEASER_ENGAGED_KEY = 'turbo-don-greeting-teaser-engaged';
const GREETING_TEASER_SEEN_KEY = 'turbo-don-greeting-teaser-seen';
const GREETING_TEASER_SESSION_KEY = 'turbo-don-greeting-teaser-session';
const LEGACY_GREETING_TEASER_KEY = 'turbo-don-greeting-teaser-done';

export const CHAT_GREETING_TEASER_TEXT =
  'Здравствуйте! Помогу подобрать оборудование или ответить на ваши вопросы.';

function clearLegacyGreetingTeaserStorage() {
  try {
    localStorage.removeItem(LEGACY_GREETING_TEASER_KEY);
    localStorage.removeItem(GREETING_TEASER_ENGAGED_KEY);
    localStorage.removeItem(GREETING_TEASER_SEEN_KEY);
    sessionStorage.removeItem(GREETING_TEASER_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function shouldScheduleGreetingTeaser() {
  clearLegacyGreetingTeaserStorage();
  return true;
}

export function dismissGreetingTeaser(setter) {
  setter(false);
}
