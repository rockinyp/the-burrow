/**
 * Whose event it is, read from its title (run ISA wall-kit
 * F1, ISC-12 to ISC-16, ISC-103): client/src/wall/people/match.ts, with the
 * spec's own probes. The names here are the spec's and made-up ones; no
 * calendar title from the family's data.
 */
import { describe, expect, test } from 'bun:test';
import { eventFaces, feedOwners, NO_FACE_WORDS, ownerOf, peopleInTitle, type NamedPerson } from '../client/src/wall/people/match.ts';
import { NO_FACE_WORDS as SERVER_NO_FACE_WORDS } from '../server/modules/pensieve/faces.ts';

const FAMILY: NamedPerson[] = [
  { id: 'u-alex', names: ['Alex'] },
  { id: 'u-sam', names: ['Sam'] },
  { id: 'u-maya', names: ['Maya'] },
  { id: 'u-leo', names: ['Leo'] },
  { id: 'u-nora', names: ['Nora'] },
  { id: 'u-eli', names: ['Eli'] },
  { id: 'u-maya', names: ['Maya'] },
  { id: 'u-eli', names: ['Eli'] },
];
const ids = (title: string, people = FAMILY) => peopleInTitle(title, people);

describe('a name in a title, as a whole word (ISC-12, ISC-15)', () => {
  test('the spec\'s probes', () => {
    expect(ids("Mleo's recital"), 'no Leo inside Mleo').toEqual([]);
    expect(ids('Rosemary chicken'), 'no Maya in Rosemary').toEqual([]);
    expect(ids('Maya and Evelyn'), 'Maya only').toEqual(['u-maya']);
    expect(eventFaces('Pick up mom and Annie', FAMILY)).toEqual({ kind: 'family' });
  });

  test('a whole word in any case, the possessive included, with either apostrophe', () => {
    expect(ids("Nora's piano")).toEqual(['u-nora']);
    expect(ids('NORA’S PIANO')).toEqual(['u-nora']);
    expect(ids('piano: nora')).toEqual(['u-nora']);
    expect(ids('(Eli) nap')).toEqual(['u-eli']);
    expect(ids("Eli's")).toEqual(['u-eli']);
  });

  test('a name touching letters or digits on either side is no name', () => {
    expect(ids('Noras piano')).toEqual([]);
    expect(ids('Mayas')).toEqual([]);
    expect(ids('Eli2 practice')).toEqual([]);
    expect(ids('xSam')).toEqual([]);
    expect(ids('Samville trip')).toEqual([]);
  });

  test('nicknames a parent listed name their person; a name nobody listed names no one', () => {
    const people: NamedPerson[] = [
      { id: 'u-cora', names: ['Cora', 'Corky', 'Cora Bee'] },
      { id: 'u-dell', names: ['Dell'] },
    ];
    expect(ids("Corky's game", people)).toEqual(['u-cora']);
    expect(ids('Cora Bee and Dell', people)).toEqual(['u-cora', 'u-dell']);
    expect(ids('Dellwood park', people)).toEqual([]);
    expect(ids('Cor practice', people)).toEqual([]);
    expect(ids('Cora  Bee recital', people)).toEqual(['u-cora']);
    expect(ids('  Cora   Bee\tand Dell ', people)).toEqual(['u-cora', 'u-dell']);
  });

  test('where two names overlap the longer wins', () => {
    const people: NamedPerson[] = [{ id: 'u-ann', names: ['Ann'] }, { id: 'u-annmarie', names: ['Ann Marie'] }];
    expect(ids('Ann Marie recital', people)).toEqual(['u-annmarie']);
    expect(ids('Ann and Ann Marie', people)).toEqual(['u-ann', 'u-annmarie']);
  });
});

describe('Mom, Dad, Mommy and Daddy give no face by themselves (ISC-103)', () => {
  test('alone, possessive or capitalised, in a title they name nobody', () => {
    for (const title of ['Pick up mom', "Dad's dentist", 'MOMMY day', 'Daddy and me', 'mom & dad dinner']) {
      expect(eventFaces(title, FAMILY), title).toEqual({ kind: 'family' });
    }
  });

  test('even a parent who lists one could not make it name someone', () => {
    const listed: NamedPerson[] = [{ id: 'u-sam', names: ['Sam', 'Mom', 'Mommy'] }, { id: 'u-alex', names: ['Dad', 'daddy'] }];
    expect(eventFaces('Pick up mom and Annie', listed)).toEqual({ kind: 'family' });
    expect(eventFaces("Daddy's run", listed)).toEqual({ kind: 'family' });
    expect(eventFaces('Mom and Sam', listed)).toEqual({ kind: 'people', ids: ['u-sam'] });
  });

  test('with the full stop a listed name may end in, they still name nobody (fix round, digest #10)', () => {
    const listed: NamedPerson[] = [{ id: 'u-mama', names: ['Mama', 'Mom.'] }, { id: 'u-papa', names: ['Papa', 'DADDY.'] }];
    expect(eventFaces('Call Mom. tonight', listed)).toEqual({ kind: 'family' });
    expect(eventFaces('Ask daddy. first', listed)).toEqual({ kind: 'family' });
    expect(eventFaces('Mama. and Papa', listed)).toEqual({ kind: 'people', ids: ['u-mama', 'u-papa'] });
  });

  test('the wall and the server refuse the same four words', () => {
    expect([...NO_FACE_WORDS].sort()).toEqual([...SERVER_NO_FACE_WORDS].sort());
    expect([...NO_FACE_WORDS].sort()).toEqual(['dad', 'daddy', 'mom', 'mommy']);
  });
});

describe('several people, in the title\'s order (ISC-13), or the whole family (ISC-14)', () => {
  test('each named person once, in the order the title names them', () => {
    expect(ids('Maya and Eli: dentist')).toEqual(['u-maya', 'u-eli']);
    expect(ids('Maya, Leo and Eli: youth group carpool')).toEqual(['u-maya', 'u-leo', 'u-eli']);
    expect(ids('Eli then Maya then Eli again')).toEqual(['u-eli', 'u-maya']);
    expect(eventFaces('Alex and Sam: call the contractor', FAMILY)).toEqual({ kind: 'people', ids: ['u-alex', 'u-sam'] });
  });

  test('a title naming no family member wears the whole family\'s mark, never one person\'s face', () => {
    for (const title of ['Church', 'Family movie night', '', '   ', 'Studio shoot']) expect(eventFaces(title, FAMILY), title).toEqual({ kind: 'family' });
    expect(eventFaces('Nora', [])).toEqual({ kind: 'family' });
  });
});

describe('an event from a feed bound to a person wears their face when its title names no one (ISC-16, generalized)', () => {
  const calendar = { feeds: [{ id: 'family', person: null }, { id: 'work', person: { id: 'u-alex' } }, { id: 'dana', person: { id: 'u-nora' } }] };

  test('the owner is the person the event\'s feed is bound to, from any feed', () => {
    expect(ownerOf(calendar, 'work:abc123')).toBe('u-alex');
    expect(ownerOf(calendar, 'dana:abc123')).toBe('u-nora');
    expect(ownerOf(calendar, 'family:abc123')).toBeNull();
  });

  test('a title that names someone wears only the people it names, never the feed owner too', () => {
    expect(eventFaces('Studio shoot', FAMILY, ownerOf(calendar, 'work:abc'))).toEqual({ kind: 'people', ids: ['u-alex'] });
    expect(eventFaces('Call with Nora', FAMILY, 'u-alex')).toEqual({ kind: 'people', ids: ['u-nora'] });
    expect(eventFaces('Alex: edit', FAMILY, 'u-alex')).toEqual({ kind: 'people', ids: ['u-alex'] });
  });

  test('no feed, or one bound to nobody, makes no one\'s event: the family\'s mark', () => {
    expect(ownerOf(null, 'work:x')).toBeNull();
    expect(ownerOf({ feeds: [{ id: 'work', person: null }] }, 'work:x')).toBeNull();
    expect(ownerOf({ feeds: [{ id: 'work', person: { id: '' } }] }, 'work:x')).toBeNull();
    expect(eventFaces('Church', FAMILY, ownerOf({ feeds: [{ id: 'work', person: null }] }, 'work:x'))).toEqual({ kind: 'family' });
  });

  test('a title marked "(Family)" is the whole family\'s, even on someone\'s personal calendar', () => {
    expect(eventFaces('Camping trip (Family)', FAMILY, 'u-alex')).toEqual({ kind: 'family' });
    expect(eventFaces('Nora recital (family)', FAMILY, 'u-nora')).toEqual({ kind: 'family' });
    expect(eventFaces('( FAMILY ) Shabbat', FAMILY, 'u-alex')).toEqual({ kind: 'family' });
    // The marker named, no one else is: a family event that names no one stays the family's.
    expect(eventFaces('Church (Family)', FAMILY, null)).toEqual({ kind: 'family' });
  });

  test('feedOwners lists every bound feed', () => {
    expect(feedOwners(calendar)).toEqual({ work: 'u-alex', dana: 'u-nora' });
    expect(feedOwners(null)).toEqual({});
  });
});
