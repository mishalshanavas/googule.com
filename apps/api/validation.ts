import { optionalSections, resultDestination, uniqueKeywords, validDisplayUrl, validSearchPhrase, DISPLAY_URL_PATTERN, ID_PATTERN, MAX_ALIASES, MAX_NAME_LENGTH, MAX_PROFILE_BYTES, MAX_RESULTS, MAX_PHOTOS, socialProfile, isResultCategory, normalizeName, phraseKey, type Profile } from '../../packages/shared/profile';
import { blockedName, blockedText } from '../../packages/shared/moderation';

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new ApiError(400, message);
}

export function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid(label + ' must be an object.');
  return value as Record<string, unknown>;
}

export function nameInput(value: unknown, limit = MAX_NAME_LENGTH) {
  if (typeof value !== 'string') invalid('Enter a search phrase.');
  const name = normalizeName(value);
  if (!validSearchPhrase(name, limit)) {
    invalid('Enter a search phrase of up to ' + limit + ' characters using letters or numbers.');
  }
  return name;
}

export function writeName(value: unknown) {
  const name = nameInput(value);
  if (blockedName(name) || blockedName(phraseKey(name))) throw new ApiError(422, 'This search is unavailable. Choose another phrase.');
  return name;
}

export function searchAliases(value: unknown, name: string) {
  if (!Array.isArray(value) || value.length > MAX_ALIASES) invalid('Add up to ' + MAX_ALIASES + ' alternate phrases.');
  return uniqueKeywords(value.map(writeName), name);
}

function field(value: unknown, label: string, limit: number, allowLineBreaks = false) {
  if (typeof value !== 'string') invalid(label + ' is required.');
  const clean = (allowLineBreaks ? value.replace(/ *[\r\n]+ */g, ' ') : value).trim();
  if (!clean || clean.length > limit || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(clean)) {
    invalid(label + ' must be between 1 and ' + limit + ' characters on one line.');
  }
  if (blockedText(clean)) throw new ApiError(422, label + ' contains text that cannot be published.');
  return clean;
}

function displayUrl(value: unknown, label: string) {
  const clean = field(value, label, 180);
  if (!DISPLAY_URL_PATTERN.test(clean)) {
    invalid(label + ' must include a domain name.');
  }
  if (!validDisplayUrl(clean)) invalid(label + ' must be a valid web address.');
  return clean;
}

function dateInput(value: unknown, label: string) {
  const date = field(value, label, 10);
  const time = Date.parse(date);
  if (date.startsWith('0000-') || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) {
    invalid(label + ' must be a valid date in YYYY-MM-DD format.');
  }
  return date;
}

export function profileInput(value: unknown): Profile {
  const input = record(value, 'Profile');
  if (!Array.isArray(input.results) || input.results.length < 1 || input.results.length > MAX_RESULTS) {
    invalid('Add between 1 and 30 results.');
  }
  const results = input.results.map((value, index) => {
    const label = 'Result ' + (index + 1);
    const result = record(value, label);
    const category = result.category;
    const thumbnail = result.thumbnail;
    if (thumbnail !== undefined && (typeof thumbnail !== 'number' || !Number.isInteger(thumbnail) ||
        thumbnail < 0 || thumbnail >= MAX_PHOTOS)) invalid(label + ' has an invalid photo.');
    if (result.featured !== undefined && typeof result.featured !== 'boolean') invalid(label + ' has an invalid featured setting.');
    if (category !== undefined && category !== '' && !isResultCategory(category)) invalid(label + ' category is invalid.');
    return {
      title: field(result.title, label + ' title', 100),
      displayUrl: displayUrl(result.displayUrl, label + ' display URL'),
      snippet: field(result.snippet, label + ' snippet', 320, true),
      ...(result.date !== undefined && result.date !== '' ? { date: dateInput(result.date, label + ' date') } : {}),
      ...(category ? { category } : {}),
      ...(thumbnail !== undefined && { thumbnail }),
      ...(result.featured === true && { featured: true }),
    };
  });
  if (results.filter(item => item.featured).length > 2) invalid('Feature up to two results.');
  const profile: Profile = { results };
  if (input.panel !== undefined) {
    const panel = record(input.panel, 'Knowledge panel');
    if (panel.facts !== undefined && (!Array.isArray(panel.facts) || panel.facts.length > 10)) {
      invalid('Add up to 10 profile facts.');
    }
    profile.panel = {
      ...(Array.isArray(panel.facts) && panel.facts.length ? { facts: panel.facts.map(value => {
        const fact = record(value, 'Profile fact');
        return { label: field(fact.label, 'Fact label', 60), value: field(fact.value, 'Fact value', 180) };
      }) } : {}),
      ...(panel.source !== undefined && panel.source !== '' ? { source: field(panel.source, 'Panel source', 180) } : {}),
      title: field(panel.title, 'Panel title', 100),
      description: field(panel.description, 'Panel description', 600, true),
      ...(panel.subtitle !== undefined && panel.subtitle !== '' ? { subtitle: field(panel.subtitle, 'Panel subtitle', 100) } : {}),
    };
    if (panel.website !== undefined && panel.website !== '') {
      const website = displayUrl(panel.website, 'Website');
      if (!resultDestination(website)) invalid('Enter a public website address.');
      profile.panel.website = website;
    }
    if (panel.hiddenSections !== undefined) {
      const hidden = panel.hiddenSections;
      if (!Array.isArray(hidden) || hidden.some(key => !optionalSections.includes(key))) invalid('Unknown profile section.');
      profile.panel.hiddenSections = optionalSections.filter(key => hidden.includes(key));
    }
    if (panel.photoCredit !== undefined && panel.photoCredit !== '') profile.panel.photoCredit = field(panel.photoCredit, 'Photo credit', 80);
    if (panel.socialLinks !== undefined) {
      if (!Array.isArray(panel.socialLinks) || panel.socialLinks.length > 10) invalid('Add up to 10 social profiles.');
      const networks = new Set<string>();
      profile.panel.socialLinks = panel.socialLinks.map(value => {
        const address = displayUrl(value, 'Social profile');
        const link = socialProfile(address);
        if (!link) invalid('Enter a supported social profile URL including the account name.');
        if (networks.has(link.network)) invalid('Add only one profile per social network.');
        networks.add(link.network);
        return address;
      });
    }
    if (panel.relatedSearches !== undefined) {
      if (!Array.isArray(panel.relatedSearches) || panel.relatedSearches.length > 6) invalid('Add up to six related searches.');
      profile.panel.relatedSearches = panel.relatedSearches.map(value => {
        const term = field(value, 'Related search', MAX_NAME_LENGTH);
        nameInput(term);
        return term;
      });
    }
    if (panel.questions !== undefined) {
      if (!Array.isArray(panel.questions) || panel.questions.length > 6) invalid('Add up to six questions.');
      profile.panel.questions = panel.questions.map(value => {
        const item = record(value, 'Question and answer');
        return { question: field(item.question, 'Question', 140), answer: field(item.answer, 'Answer', 400, true) };
      });
    }
  }
  // Enforce the limit on the submitted object as well as on the sanitized representation.
  if (Buffer.byteLength(JSON.stringify(input)) > MAX_PROFILE_BYTES || Buffer.byteLength(JSON.stringify(profile)) > MAX_PROFILE_BYTES) {
    throw new ApiError(413, 'The profile exceeds 12 KiB. Shorten the text or remove some results.');
  }
  return profile;
}

export function uploadId(value: unknown) {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) invalid('Choose a photo and upload it again.');
  return value;
}
