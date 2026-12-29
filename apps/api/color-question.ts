// Limit typo recovery to a single subject inside an explicit color question.
function singular(word: string) {
  return word.replace(/([^siu])s$/, '$1');
}

function similarSubject(left: string, right: string) {
  const a = singular(left);
  const b = singular(right);
  if (a === b) return true;
  const length = Math.min(a.length, b.length);
  const budget = length >= 9 && a.slice(0, 4) === b.slice(0, 4) ? 4 : Math.min(3, Math.floor(length / 3));
  if (!budget || Math.abs(a.length - b.length) > budget || a.slice(0, 3) !== b.slice(0, 3)) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + Number(a[i - 1] !== b[j - 1])));
    }
    previous = row;
  }
  return previous[b.length] <= budget;
}

const colors = new Set('blue yellow green orange red black white brown pink purple violet grey gray gold silver'.split(' '));

function colorClaim(topic: string) {
  const clean = topic.replace(/[?!.。！？]+$/, '').trim();
  const claim = /^(?:the )?(?:colou?r of )?(?:(?:the|a|an) )?([a-z]+) (?:is|are) ([a-z]+)$/.exec(clean)
    ?? /^(?:is|are) (?:(?:the|a|an) )?([a-z]+) ([a-z]+)$/.exec(clean);
  return claim && colors.has(claim[2]) ? claim : undefined;
}

export function colorTopic(topic: string) {
  const claim = colorClaim(topic);
  return claim && 'color:' + singular(claim[1]);
}

export function colorQuestion(topic: string, query: string) {
  const claim = colorClaim(topic);
  if (!claim) return;
  const clean = query.replace(/[?!.。！？]+$/, '').trim();
  const open = /^(?:what(?: is| are|['’]s)? )?(?:the )?col(?:ou?r|ar) (?:of|is|are) (?:the |a |an )?([a-z]+)$/.exec(clean);
  if (open && similarSubject(claim[1], open[1])) return 'open';
  const subject = /^(?:the )?([a-z]+) colou?r$/.exec(clean);
  if (subject && similarSubject(claim[1], subject[1])) return 'open';
  const question = colorClaim(clean);
  if (!question || !similarSubject(claim[1], question[1])) return;
  return question[2].replace('grey', 'gray') === claim[2].replace('grey', 'gray') ? 'same' : 'opposite';
}
