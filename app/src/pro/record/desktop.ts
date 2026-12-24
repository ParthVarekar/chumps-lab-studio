/** What the desktop app adds to recording: its own list of screens and windows, and a small bar that stays when our window steps aside (electron/record.cjs). */
export interface Source { id: string; name: string; screen: boolean; picture: string }
interface Studio {
	recordSources?: () => Promise<Source[]>;
	recordChoose?: (id: string, sound: boolean) => void;
	recordBar?: (state: 'start' | 'stop' | { time: string; paused: boolean; level: number; quiet: boolean }) => void;
	/** Takes the shortcut for zooming from Windows while it records (null: gives it back). `test`: only looks whether it is free. False: another program has it. */
	recordKeys?: (o: { keys: string; seconds: number; amount: number; screen: boolean; test?: boolean } | null) => Promise<boolean>;
	onRecordCommand?: (f: (what: 'stop' | 'pause') => void) => () => void;
}
export const studio = (window as unknown as { studio?: Studio }).studio;
export const ownChoice = !!studio?.recordSources;
