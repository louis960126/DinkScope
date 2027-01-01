// Use the Windows inbox AppxPackaging COM implementation. No certificate or
// registration is involved. Method order is defined by AppxPackaging.h.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Collections.Generic;

public static class DinkScopeMsix
{
    [ComImport, Guid("5842a140-ff9f-4166-8f5c-62f5b7b0c781")]
    private class AppxFactory { }

    [StructLayout(LayoutKind.Sequential)]
    private struct PackageSettings
    {
        public int ForceZip32;
        public IntPtr HashMethod;
    }

    [ComImport, Guid("beb94909-e451-438b-b5a7-d79e767b75d8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAppxFactory
    {
        void CreatePackageWriter(IStream output, ref PackageSettings settings, out IAppxPackageWriter writer);
        void CreatePackageReader(IStream input, out IAppxPackageReader reader);
        void CreateManifestReader(IStream input, [MarshalAs(UnmanagedType.IUnknown)] out object reader);
    }

    [ComImport, Guid("9099e33b-246f-41e4-881a-008eb613f858"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAppxPackageWriter
    {
        void AddPayloadFile([MarshalAs(UnmanagedType.LPWStr)] string name,
            [MarshalAs(UnmanagedType.LPWStr)] string mime, int compression, IStream content);
        void Close(IStream manifest);
    }

    [ComImport, Guid("b5c49650-99bc-481c-9a34-3d53a4106708"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAppxPackageReader
    {
        void GetBlockMap([MarshalAs(UnmanagedType.IUnknown)] out object blockMap);
        void GetFootprintFile(int type, [MarshalAs(UnmanagedType.IUnknown)] out object file);
        void GetPayloadFile([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.IUnknown)] out object file);
        void GetPayloadFiles([MarshalAs(UnmanagedType.IUnknown)] out object files);
        void GetManifest([MarshalAs(UnmanagedType.IUnknown)] out object manifest);
    }

    [DllImport("shlwapi.dll", ExactSpelling=true, CharSet=CharSet.Unicode, PreserveSig=false)]
    private static extern void SHCreateStreamOnFileEx(string name, uint mode, uint attrs, bool create, IStream parent, out IStream stream);

    [DllImport("urlmon.dll", ExactSpelling=true, CharSet=CharSet.Unicode, PreserveSig=false)]
    private static extern void CreateUri(string uri, uint flags, UIntPtr reserved, out IntPtr result);

    private static IStream Open(string name, bool create=false)
    {
        // CREATE | WRITE | SHARE_EXCLUSIVE for the new file, READ | SHARE_DENY_WRITE for inputs.
        SHCreateStreamOnFileEx(name, create ? 0x1011u : 0x20u, 0x80, create, null, out var stream);
        return stream;
    }

    private static void Release(object value)
    {
        if (value != null) Marshal.FinalReleaseComObject(value);
    }

    public static void Create(string destination, string manifestPath, SortedDictionary<string,string> payload)
    {
        if (File.Exists(destination)) throw new IOException("Create a unique MSIX destination.");
        var factory = (IAppxFactory)new AppxFactory();
        var manifest = Open(manifestPath);
        IStream output = null;
        IAppxPackageWriter writer = null;
        var settings = new PackageSettings();
        try
        {
            factory.CreateManifestReader(manifest, out var validated);
            Release(validated);
            manifest.Seek(0, 0, IntPtr.Zero);
            output = Open(destination, true);
            CreateUri("http://www.w3.org/2001/04/xmlenc#sha256", 0, UIntPtr.Zero, out settings.HashMethod);
            factory.CreatePackageWriter(output, ref settings, out writer);
            foreach (var entry in payload)
            {
                string mime = Path.GetExtension(entry.Key).ToLowerInvariant() switch
                {
                    ".png" => "image/png",
                    ".html" => "text/html",
                    ".txt" => "text/plain",
                    ".json" => "application/json",
                    ".zip" => "application/zip",
                    _ => "application/octet-stream"
                };
                var stream = Open(entry.Value);
                try { writer.AddPayloadFile(entry.Key, mime, mime == "application/zip" ? 0 : 1, stream); }
                finally { Release(stream); }
            }
            writer.Close(manifest);
        }
        finally
        {
            Release(writer);
            Release(output);
            Release(manifest);
            if (settings.HashMethod != IntPtr.Zero) Marshal.Release(settings.HashMethod);
            Release(factory);
        }
    }

    public static void Verify(string package, SortedDictionary<string,string> payload)
    {
        var factory = (IAppxFactory)new AppxFactory();
        var stream = Open(package);
        IAppxPackageReader reader = null;
        try
        {
            factory.CreatePackageReader(stream, out reader);
            reader.GetManifest(out var manifest);
            Release(manifest);
            reader.GetBlockMap(out var map);
            Release(map);
            foreach (var name in payload.Keys)
            {
                reader.GetPayloadFile(name, out var part);
                Release(part);
            }
        }
        finally
        {
            Release(reader);
            Release(stream);
            Release(factory);
        }
    }
}
