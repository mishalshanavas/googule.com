import type { Profile } from './profile';

export interface ProfileDraft extends Profile { name: string }
export interface DraftPhoto { source: string; base64: string }
export interface DraftPreview extends ProfileDraft { photos?: DraftPhoto[]; linkedSources?: string[] }

export function playfulResults(name: string) {
  const person = name.trim() || 'Someone';
  const jokes = [
    ['tabs', 'Browser tabs', 'open-tabs', '47 browser tabs cleared of all charges in mysterious music case',
      person + ' closed 47 tabs to find out which one was playing music. It was the phone.'],
    ['reply', 'The group chat', 'group-chat', 'Group chat appoints first full-time “What’s the plan?” correspondent',
      person + ' asked what the plan was. The group referred them to the pinned message, which was a poll asking what the plan was.'],
    ['spoon', 'Spoon race', 'just-for-fun', 'Photo finish at school spoon race leaves egg with difficult decision',
      person + ' finished second by half a second. The egg finished first and has asked to compete independently next year.'],
    ['plane', 'Paper plane', 'paper-plane', 'Paper plane lands in staff room, immediately placed on return flight',
      person + ' sent a paper plane through an open window. It came back graded, with a note asking them to show their working.'],
    ['snack', 'Fridge inspection', 'snack-detective', 'Fridge checked for sixth time in ten minutes',
      person + ' confirmed the contents had stayed exactly the same. A seventh inspection is scheduled for right after this sentence.'],
    ['pillow', 'Morning alarm', 'pillow-fort', 'Alarm clock resigns after years in advisory role',
      '“I thought I was in charge of waking ' + person + ' up,” the clock said. “Apparently I just announce when there are nine minutes left.”'],
    ['socks', 'Lost and found', 'sock-match', 'Missing sock found living under new identity',
      person + ' spotted the sock on the end of a mop. “I have a job now,” it said. “Please stop looking for me.”'],
    ['rain', 'Weather forecast', 'puddle-jump', 'Weather service replaces expensive radar with one person’s laundry',
      'Rain now begins exactly 40 seconds after ' + person + ' hangs out the washing. A second load has been requested to help local farmers.'],
    ['code', 'Production incident', 'last-fix', 'Developer solves three-day bug by inviting colleague to watch',
      person + ' called someone over to demonstrate the problem. The code ran perfectly. The colleague has been asked to stay in the room.'],
    ['eta', 'On my way', 'arrival-time', '“Five minutes away” now recognized as a location',
      'Researchers traced the phrase back to ' + person + ' standing in front of a wardrobe, holding two shirts.'],
  ];
  return jokes.map(([id, label, path, title, punchline]) => ({
    id, label, result: { title, displayUrl: 'playground.example/' + path, snippet: 'Just for fun — ' + punchline },
  }));
}
