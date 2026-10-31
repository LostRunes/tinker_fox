// RFID tags and cards as parts: each one registers itself while it exists, and readers look for a tag
// "held over" them (by part id) every time they talk to a card.
import { PinDevice } from '../../sim/device';

export type TagKind = 'mifare' | 'ntag' | 'em4100';
export interface Tag {
  kind: TagKind;
  uid: number[];
  /** Part id of the reader it is held over. */
  over: string;
}
const TAGS = new Set<Tag>();

/** A pin-less device that keeps its tag registered for as long as the part is in the circuit. */
export class TagDevice extends PinDevice {
  constructor(readonly tag: Tag) {
    super({}, -1, -1);
    TAGS.add(tag);
  }
  detach() {
    super.detach();
    TAGS.delete(this.tag);
  }
}

/** The tag of one of `kinds` held over reader `readerId`, if any. */
export function tagOver(readerId: string, kinds: TagKind[]) {
  for (const t of TAGS) if (t.over === readerId && kinds.includes(t.kind)) return t;
  return undefined;
}

/** A reader's card: a held-over tag when there is one, otherwise the reader's own card settings. */
export function readerCard<T extends { present: boolean; uid: number[] }>(readerId: string, kinds: TagKind[], own: T): T {
  return new Proxy(own, {
    get(target, key, receiver) {
      const t = tagOver(readerId, kinds);
      if (t && key === 'present') return true;
      if (t && key === 'uid') return t.uid;
      return Reflect.get(target, key, receiver);
    },
  });
}
