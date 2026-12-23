# Puts a version block and an icon into a Windows program (see win-exe.mts). What it had of both is removed first.
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Dir)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.ComponentModel; using System.IO; using System.Runtime.InteropServices;
public static class ExeResources {
	delegate bool NameProc(IntPtr m, IntPtr type, IntPtr name, IntPtr p); delegate bool LangProc(IntPtr m, IntPtr type, IntPtr name, ushort lang, IntPtr p);
	[DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryEx(string f, IntPtr h, uint flags);
	[DllImport("kernel32", SetLastError = true)] static extern bool FreeLibrary(IntPtr m);
	[DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumResourceNamesW(IntPtr m, IntPtr type, NameProc f, IntPtr p);
	[DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool EnumResourceLanguagesW(IntPtr m, IntPtr type, IntPtr name, LangProc f, IntPtr p);
	[DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr BeginUpdateResourceW(string f, bool clear);
	[DllImport("kernel32", SetLastError = true)] static extern bool UpdateResourceW(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
	[DllImport("kernel32", SetLastError = true)] static extern bool EndUpdateResourceW(IntPtr h, bool discard);
	static void Ok(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
	public static void Apply(string exe, string dir) {
		var old = new List<Tuple<int, string, IntPtr, ushort>>(); var m = LoadLibraryEx(exe, IntPtr.Zero, 0x22); if (m == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
		foreach (var type in new[] { 3, 14, 16 }) EnumResourceNamesW(m, (IntPtr)type, (a, t, name, p) => {
			string s = ((long)name >> 16) == 0 ? null : Marshal.PtrToStringUni(name); var id = s == null ? name : IntPtr.Zero;
			EnumResourceLanguagesW(m, t, name, (b, u, n, lang, q) => { old.Add(Tuple.Create(type, s, id, lang)); return true; }, IntPtr.Zero); return true; }, IntPtr.Zero);
		FreeLibrary(m);
		var h = BeginUpdateResourceW(exe, false); if (h == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
		foreach (var o in old) { var n = o.Item2 == null ? o.Item3 : Marshal.StringToHGlobalUni(o.Item2); Ok(UpdateResourceW(h, (IntPtr)o.Item1, n, o.Item4, null, 0)); }
		for (int i = 1; File.Exists(Path.Combine(dir, "icon-" + i + ".bin")); i++) { var b = File.ReadAllBytes(Path.Combine(dir, "icon-" + i + ".bin")); Ok(UpdateResourceW(h, (IntPtr)3, (IntPtr)i, 1033, b, (uint)b.Length)); }
		var g = File.ReadAllBytes(Path.Combine(dir, "group.bin")); Ok(UpdateResourceW(h, (IntPtr)14, (IntPtr)1, 1033, g, (uint)g.Length));
		var v = File.ReadAllBytes(Path.Combine(dir, "version.bin")); Ok(UpdateResourceW(h, (IntPtr)16, (IntPtr)1, 1033, v, (uint)v.Length));
		Ok(EndUpdateResourceW(h, false));
	}
}
'@
[ExeResources]::Apply((Resolve-Path -LiteralPath $Exe).Path, (Resolve-Path -LiteralPath $Dir).Path)
