/**
 * Pictures for ideas ("internet", "bug", "deadline"), for the picture-on-a-word tool, the pacing check and Auto Edit.
 *
 *   node ../node_modules/tsx/dist/cli.mjs scripts/gen-ideas.mts [--check]
 *
 * The drawings are Lucide's (ISC licence, already a dependency of the app: lucide-react). This table says which of them we
 * use and for which spoken words; the first word is the best match. The result is written to shared/ideas.gen.ts, so the
 * editor, the AI and the renderer never need the icon package or the network for it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'app/shared/ideas.gen.ts');

/** icon: words (underscore = a space in a phrase). */
const TABLE: Record<string, string> = {
	// ---- computers and networks
	wifi: 'wifi internet online connection wireless hotspot',
	'wifi-off': 'offline no_internet no_wifi disconnected',
	network: 'network lan topology nodes',
	router: 'router modem gateway',
	server: 'server host hosting backend vps rack',
	'server-crash': 'crash server_down outage downtime',
	database: 'database sql table records postgres storage_engine',
	'hard-drive': 'disk hard_drive ssd storage partition',
	cpu: 'cpu processor chip cores hardware',
	'memory-stick': 'memory ram gigabytes stack heap',
	gpu: 'gpu graphics_card vram graphics',
	monitor: 'screen monitor display desktop',
	laptop: 'laptop computer pc machine notebook_computer',
	'pc-case': 'tower gaming_pc build_a_pc workstation',
	keyboard: 'keyboard typing type keys shortcut shortcuts',
	mouse: 'mouse scroll_wheel',
	'mouse-pointer-click': 'click clicking tap button press',
	smartphone: 'phone mobile smartphone app android iphone',
	usb: 'usb stick bootable flash_drive',
	printer: 'printer printing',
	bluetooth: 'bluetooth pairing',
	cloud: 'cloud aws azure saas',
	'cloud-download': 'cloud_sync backup',
	globe: 'website web world browser global internet_site domain url',
	'app-window': 'window application program software browser_tab gui',
	layers: 'layer layers levels stack_of',
	blocks: 'module modules extension plugin plugins component components',
	package: 'package packages dependency dependencies library install installer npm',
	container: 'container containers docker_container',
	power: 'power restart reboot shutdown turn_on switch_on',
	plug: 'plug connect connector socket',
	'battery-charging': 'battery charge charging energy',
	'battery-low': 'low_battery drained tired',
	// ---- code
	'code-xml': 'code coding programming html source_code markup',
	terminal: 'terminal command commands shell bash cli prompt_line',
	bug: 'bug bugs debug debugging glitch',
	'bug-off': 'fixed debugged no_bugs',
	'git-branch': 'branch branches fork git',
	'git-merge': 'merge merging combine',
	'git-pull-request': 'pull_request contribution',
	'git-commit-horizontal': 'commit commits checkpoint',
	braces: 'json object braces scope',
	brackets: 'array arrays brackets index',
	variable: 'variable variables value values',
	repeat: 'loop loops repeat repeating iteration again_and_again cycle',
	infinity: 'infinite forever endless unlimited',
	split: 'if_else condition conditional either decision branch_off',
	workflow: 'workflow pipeline process automation flow',
	binary: 'binary zeros_and_ones bits bytes machine_code',
	hash: 'hash number_sign hashtag',
	regex: 'regex pattern matching',
	webhook: 'webhook api endpoint integration',
	'circuit-board': 'circuit electronics motherboard arduino',
	hammer: 'compile compiler build building make construct',
	'square-function': 'function functions method',
	'message-square-code': 'comment comments review code_review',
	pointer: 'pointer pointers points_to pointing',
	'list-ordered': 'steps order sequence instructions first_second',
	'list-checks': 'checklist todo tasks done_list requirements',
	'text-cursor-input': 'input form field text_box',
	equal: 'equal equals same assignment',
	calculator: 'calculate calculator math maths arithmetic sum',
	sigma: 'total formula equation',
	percent: 'percent percentage discount',
	'test-tube-diagonal': 'test tests testing unit_test trial',
	'flask-conical': 'experiment experiments lab science research chemistry',
	// ---- files and data
	folder: 'folder directory folders project_folder',
	'file-text': 'file document text_file documentation docs notes_file',
	'file-code': 'script source_file python_file code_file',
	files: 'files documents',
	copy: 'copy copies duplicate clone copy_paste copypaste copypasting',
	'clipboard-paste': 'paste pasted clipboard',
	download: 'download downloads downloading get_it',
	upload: 'upload uploading publish deploy deployment ship',
	save: 'save saved saving',
	'trash-2': 'delete deleted remove trash garbage throw_away',
	archive: 'archive zip compress compressed old_files',
	search: 'search find looking look_for google_it lookup',
	'scan-text': 'read reads scan ocr recognise recognize',
	table: 'spreadsheet excel rows columns',
	'chart-column-increasing': 'growth increase stats statistics analytics benchmark results',
	'chart-line': 'trend graph chart performance curve',
	'chart-pie': 'portion split_of_total proportion pie_chart',
	'trending-up': 'faster better improve improvement rising up_and_up',
	'trending-down': 'drop falling decline worse decrease slower',
	filter: 'filter sort narrow_down',
	'qr-code': 'qr_code scan_me',
	link: 'link links chain connect_them',
	bookmark: 'bookmark save_for_later',
	inbox: 'inbox queue backlog',
	// ---- security
	lock: 'lock locked secure security private encryption encrypted password_protected',
	'lock-open': 'unlock unlocked open_access',
	key: 'key api_key password credential token login_key',
	shield: 'shield protect protection safe safety defend antivirus firewall',
	'shield-check': 'trusted verified_safe guard secured',
	'shield-alert': 'vulnerability exploit attack threat hack hacked hacker',
	'fingerprint-pattern': 'fingerprint identity biometric',
	eye: 'see watch look visible view watching',
	'eye-off': 'hide hidden invisible secret secrets blind',
	'hat-glasses': 'anonymous incognito spy undercover',
	virus: 'virus malware infection',
	skull: 'dead death kill killed deadly danger_zone',
	// ---- AI
	bot: 'ai bot robot assistant agent chatbot',
	brain: 'brain intelligence smart think thinking mind learn_deep neural',
	'brain-circuit': 'model neural_network machine_learning language_model llm',
	sparkles: 'magic generate generated generative new shiny',
	'wand-sparkles': 'wizard automatic automatically effortless',
	mic: 'microphone voice record recording speak speaking voiceover',
	'audio-lines': 'sound audio waveform noise loudness',
	'message-circle': 'chat message talk conversation reply ask',
	languages: 'translate translation language languages english',
	// ---- making videos
	video: 'video camera filming footage youtube_video',
	clapperboard: 'movie scene film take director',
	film: 'clip clips reel timeline_clip',
	play: 'play start_it watch_it run_it',
	pause: 'pause paused wait_there',
	scissors: 'cut cutting trim edit_out remove_silence',
	'sliders-horizontal': 'settings adjust options controls customise customize configuration tweak',
	palette: 'color colour colors colours theme design paint',
	paintbrush: 'draw drawing art brush style',
	image: 'image picture photo photos wallpaper screenshot',
	captions: 'captions subtitles subtitle',
	music: 'music song track melody',
	'volume-2': 'loud volume speaker_sound hear listen',
	'volume-x': 'mute muted silent silence quiet',
	headphones: 'headphones listening podcast_listen',
	'zoom-in': 'zoom zoom_in closer magnify detail',
	crop: 'crop resize',
	move: 'move drag moving position',
	type: 'font text typography letters words',
	'thumbs-up': 'like good approve nice great agree',
	'thumbs-down': 'dislike bad awful disagree hate',
	bell: 'notification subscribe reminder alert_me bell',
	users: 'people audience community team everyone subscribers followers viewers',
	user: 'user account person profile me',
	'share-2': 'share sharing spread',
	'monitor-play': 'tutorial course lesson stream demo',
	// ---- time and work
	clock: 'time clock hour hours minutes later schedule',
	timer: 'timer seconds countdown fast_time quick_timer',
	hourglass: 'waiting wait patience loading slow takes_forever',
	'calendar-days': 'day days date calendar week month deadline',
	'alarm-clock': 'morning alarm wake_up late',
	history: 'history undo previous version go_back rollback',
	'refresh-cw': 'update updates refresh reload updating sync retry',
	loader: 'progress_wheel spinning buffering',
	zap: 'fast speed quick instant electricity lightning energy_burst',
	rocket: 'launch rocket boost take_off startup liftoff',
	gauge: 'speedometer performance_meter limit overclock',
	target: 'goal target focus aim exactly precise',
	flag: 'finish milestone finish_line',
	'map-pin': 'place location address where here_it_is',
	map: 'map route roadmap journey',
	compass: 'direction explore guide navigation discover',
	signpost: 'choose options_ahead crossroads which_way',
	milestone: 'chapter next_step',
	briefcase: 'job work business career professional',
	building: 'company office corporate',
	handshake: 'deal agreement partnership',
	megaphone: 'announce announcement marketing promote',
	presentation: 'presentation explain slide teach',
	'graduation-cap': 'learn student school college graduate study degree',
	'book-open': 'book manual read_the_docs reading chapter_of_a_book',
	'notebook-pen': 'write notes note journal',
	pencil: 'edit editing change modify pencil',
	lightbulb: 'idea ideas tip insight trick solution aha',
	puzzle: 'puzzle piece problem missing_piece fits',
	wrench: 'fix repair fixing tool configure maintenance',
	'tool-case': 'tools toolkit toolbox equipment',
	cog: 'system engine mechanism gear internals',
	'triangle-alert': 'warning error errors careful caution mistake wrong',
	'octagon-x': 'stop blocked failure failed fail nope',
	'circle-check': 'done success works working correct passed right_answer yes',
	'circle-x': 'no incorrect rejected cancel',
	'circle-question-mark': 'question why confused what_is unknown help',
	info: 'info information details fact',
	ban: 'banned forbidden not_allowed never',
	'toggle-right': 'enable enabled switch on toggle_on',
	'toggle-left': 'disable disabled off',
	'log-in': 'login log_in sign_in enter',
	'door-open': 'exit leave way_out open_door',
	'life-buoy': 'rescue support save_me',
	// ---- money and things
	'dollar-sign': 'dollar money price cost expensive',
	coins: 'coins cheap savings change_money',
	banknote: 'cash pay payment salary',
	'credit-card': 'card subscription checkout',
	'piggy-bank': 'budget save_money',
	'shopping-cart': 'buy shop shopping purchase order_online',
	tag: 'label tag name_tag free sale',
	gift: 'gift free_gift present giveaway bonus',
	trophy: 'winner win best champion award first_place',
	medal: 'rank medal second_place',
	crown: 'king premium boss number_one',
	star: 'star favourite favorite rating review_star',
	heart: 'love heart favourite_thing',
	flame: 'fire hot popular burn heat trending',
	bomb: 'bomb explode boom explosion destroy',
	ghost: 'ghost scary haunted disappeared',
	'gamepad-2': 'game games gaming play_games',
	dices: 'random luck chance gamble',
	magnet: 'attract magnet pull_in',
	scale: 'compare comparison versus balance fair trade_off',
	weight: 'heavy bloated weight',
	feather: 'lightweight light tiny simple small',
	box: 'box product inside_the_box',
	coffee: 'coffee break relax',
	pizza: 'pizza slice food hungry',
	car: 'car drive vehicle',
	plane: 'travel flight plane airport',
	house: 'home house at_home',
	leaf: 'nature environment organic green',
	mountain: 'mountain challenge climb difficult hard',
	sun: 'light_mode sunny bright',
	moon: 'dark_mode night sleep dark',
	snowflake: 'cold freeze frozen freezing ice',
	'cloud-lightning': 'storm trouble disaster nightmare',
	umbrella: 'insurance rainy_day covered',
	'traffic-cone': 'under_construction work_in_progress beta',
	smile: 'happy smile fun enjoy',
	frown: 'sad unhappy unfortunately',
	angry: 'angry rage furious annoying annoyed',
	laugh: 'funny laugh joke hilarious',
	'party-popper': 'party celebrate congratulations finally hooray',
	hand: 'hello hi hold_on wave',
	footprints: 'step_by_step walk trace path',
	anchor: 'anchor stable solid',
	atom: 'physics atom quantum react_atom',
	dna: 'dna genetics biology',
	telescope: 'space_view future vision',
	satellite: 'satellite orbit signal_from_space',
	earth: 'planet earth country international',
	shapes: 'shapes geometry basics fundamentals',
	ruler: 'measure size length exact',
	tornado: 'chaos mess messy whirlwind',
	spline: 'curves smooth easing',
	'layout-grid': 'layout dashboard grid workspace',
	'panels-top-left': 'interface ui layout_panels',
	'square-stack': 'stack_overflow pile',
	'square-terminal': 'console command_line hello_world',
	'arrow-right-left': 'swap exchange switch_between convert',
	'corner-down-left': 'enter_key return_key hit_enter',
	'circle-dollar-sign': 'profit revenue monetize earn',
	'hand-coins': 'donate donation sponsor',
	recycle: 'reuse recycle reusable',
	sprout: 'beginner beginners grow start_small',
	dumbbell: 'practice exercise strong training workout',
	'venetian-mask': 'fake pretend pretends disguise lie',
	swords: 'fight battle war versus_mode',
	siren: 'emergency urgent police',
	'message-square-quote': 'quote said saying',
	'at-sign': 'email_address mention handle',
	mail: 'email mail newsletter send_message',
	send: 'send submit deliver',
	contact: 'contact contacts reach_out',
	'id-card': 'id licence license credentials',
	accessibility: 'accessibility accessible inclusive',
	newspaper: 'news article headline',
	receipt: 'bill invoice receipt',
};

type Node = [string, Record<string, string | number>];
/** Which shapes get the colour, when the outline alone would not say what the picture is. Found by looking at the sheet. */
const FILL: Record<string, number[]> = {
	'server-crash': [0], gpu: [0], 'cloud-download': [2], 'battery-charging': [1, 3], 'text-cursor-input': [1], 'test-tube-diagonal': [0], 'flask-conical': [0], 'trash-2': [2],
	'wand-sparkles': [0], 'message-circle': [0], bell: [1], users: [3, 0], user: [1, 0], hourglass: [2], history: [0], gauge: [1], flag: [0], 'map-pin': [0], presentation: [1],
	lightbulb: [0], 'triangle-alert': [0], heart: [0], flame: [0], coffee: [2], car: [0], leaf: [0], moon: [0], 'cloud-lightning': [0], telescope: [0, 3], sprout: [1], siren: [0], 'shopping-cart': [1],
	scale: [1, 3], 'log-in': [2], 'share-2': [0, 1, 2], 'hat-glasses': [1], music: [1, 2], pause: [0, 1], hammer: [2], brain: [2, 5], footprints: [0, 1], infinity: [0],
};

/** A shape whose outline closes: it can be filled. */
const closed = ([tag, a]: Node) => ['rect', 'circle', 'ellipse', 'polygon'].includes(tag) || (tag === 'path' && /[zZ]\s*$/.test(String(a.d ?? '')));
/** Rough size of a shape, to pick the largest one. */
function extent([tag, a]: Node): number {
	const n = (k: string) => Number(a[k] ?? 0);
	if (tag === 'rect') return n('width') * n('height');
	if (tag === 'circle') return (2 * n('r')) ** 2;
	if (tag === 'ellipse') return 4 * n('rx') * n('ry');
	const v = String(a.d ?? a.points ?? '').match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
	return Math.min(400, v.length * 8);
}

const ICONS = path.join(ROOT, 'node_modules/lucide-react/dist/esm/icons');
const out: string[] = [], taken = new Map<string, string>(), problems: string[] = [];
for (const [name, words] of Object.entries(TABLE)) {
	const file = path.join(ICONS, `${name}.mjs`);
	if (!existsSync(file)) { problems.push(`no icon "${name}"`); continue; }
	// An icon that was renamed is a file that only points to its new name.
	const moved = /export\s*\{[^}]*\}\s*from\s*'\.\/([\w-]+)\.mjs'/.exec(readFileSync(file, 'utf8'))?.[1];
	const mod = (await import(pathToFileURL(moved ? path.join(ICONS, `${moved}.mjs`) : file).href)) as { __iconData?: { node: Node[] } };
	const nodes = (mod.__iconData?.node ?? []).map(([tag, attrs]) => { const { key: _key, ...rest } = attrs; return [tag, rest] as Node; });
	if (!nodes.length) { problems.push(`"${name}" has no shapes`); continue; }
	for (const i of FILL[name] ?? []) if (!nodes[i]) problems.push(`"${name}" has no shape ${i}`);
	const list = words.split(/\s+/).filter(Boolean).map((w) => w.replace(/_/g, ' '));
	for (const w of list) { if (taken.has(w)) problems.push(`"${w}" is used by both ${taken.get(w)} and ${name}`); taken.set(w, name); }
	const shapes = nodes.map((n, i) => ({ i, n, size: extent(n) })).filter((x) => closed(x.n) && x.size > 14).sort((a, b) => b.size - a.size);
	const fill = FILL[name] ?? shapes.slice(0, 1).map((x) => x.i);
	out.push(`\t{ id: ${JSON.stringify(name)}, words: ${JSON.stringify(list)}, fill: ${JSON.stringify(fill)}, nodes: ${JSON.stringify(nodes)} },`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
const code = `// Generated by scripts/gen-ideas.mts. Drawings: Lucide (https://lucide.dev), ISC licence.\nimport type { Idea } from './ideas';\n\nexport const IDEA_DATA: Idea[] = [\n${out.join('\n')}\n];\n`;
if (process.argv.includes('--check')) {
	if (!existsSync(OUT) || readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') !== code) { console.error('shared/ideas.gen.ts is out of date: run scripts/gen-ideas.mts'); process.exit(1); }
} else writeFileSync(OUT, code);
console.log(`${out.length} pictures for ${taken.size} words (${Math.round(code.length / 1024)} KB)`);
