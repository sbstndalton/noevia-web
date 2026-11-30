// Every v2 message key, as a type. Type-only imports: nothing here ships. A new area adds one line to each of the two unions.
import type { AuthKey } from './auth/en-GB';
import type { CommonKey } from './common/en-GB';
import type { ShellKey } from './shell/en-GB';
import type { ChatKey } from './chat/en-GB';
import type { SettingsKey } from './settings/en-GB';

/** Keys of every area. A mistyped key does not compile. */
export type V2Key = AuthKey | CommonKey | ShellKey | ChatKey | SettingsKey;
/** Plural messages are written as `<base>.one` and `<base>.other`; t.plural takes the base. */
export type V2PluralKey = V2Key extends infer K ? (K extends `${infer B}.one` ? B : never) : never;
