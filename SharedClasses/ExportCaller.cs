using System;
using System.Collections;
using System.Dynamic;
using System.Globalization;
using System.Threading.Tasks;

namespace vMenuShared
{
    /// <summary>
    /// Calls resource exports without the C# 'dynamic' keyword.
    ///
    /// FiveM for GTAV Enhanced runs old (Mono-era) C# resources in a legacy
    /// compatibility sandbox that refuses Microsoft.CSharp.RuntimeBinder, so
    /// every <c>Exports["res"].fn(...)</c> call compiled as 'dynamic' throws a
    /// SecurityException. ExportSet is a DynamicObject, so we call its
    /// TryInvokeMember directly with a minimal binder that only carries the
    /// member name. The dynamic dispatch inside ExportSet itself lives in the
    /// trusted CitizenFX.Core assembly, so it is allowed.
    /// </summary>
    public static class ExportCaller
    {
        private sealed class NameBinder : InvokeMemberBinder
        {
            public NameBinder(string name, int argCount) : base(name, false, new CallInfo(argCount)) { }

            public override DynamicMetaObject FallbackInvokeMember(DynamicMetaObject target, DynamicMetaObject[] args, DynamicMetaObject errorSuggestion)
                => throw new NotSupportedException();

            public override DynamicMetaObject FallbackInvoke(DynamicMetaObject target, DynamicMetaObject[] args, DynamicMetaObject errorSuggestion)
                => throw new NotSupportedException();
        }

        /// <summary>Invokes export <paramref name="name"/> on an export set (the value of <c>Exports["resource"]</c>).</summary>
        public static object Invoke(object exportSet, string name, params object[] args)
        {
            args ??= new object[0];
            if (exportSet is DynamicObject d && d.TryInvokeMember(new NameBinder(name, args.Length), args, out var result))
            {
                return result;
            }
            throw new InvalidOperationException($"Export '{name}' is not available.");
        }

        /// <summary>Invokes an export and awaits its result if the export is asynchronous.</summary>
        public static async Task<object> InvokeAsync(object exportSet, string name, params object[] args)
        {
            var result = Invoke(exportSet, name, args);
            if (result is Task<object> to)
            {
                return await to;
            }
            if (result is Task t)
            {
                await t;
                return null;
            }
            return result;
        }

        // ---- result conversion helpers (no 'dynamic' involved) ----

        public static bool ToBool(object v, bool fallback = false)
        {
            v = First(v);
            switch (v)
            {
                case null: return fallback;
                case bool b: return b;
                case string s: return bool.TryParse(s, out var r) ? r : fallback;
                case IConvertible c:
                    try { return c.ToDouble(CultureInfo.InvariantCulture) != 0; } catch { return fallback; }
                default: return fallback;
            }
        }

        public static double ToDouble(object v, double fallback = 0)
        {
            v = First(v);
            switch (v)
            {
                case null: return fallback;
                case string s: return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var r) ? r : fallback;
                case IConvertible c:
                    try { return c.ToDouble(CultureInfo.InvariantCulture); } catch { return fallback; }
                default: return fallback;
            }
        }

        public static int ToInt(object v, int fallback = 0)
        {
            v = First(v);
            switch (v)
            {
                case null: return fallback;
                case string s: return int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var r) ? r : fallback;
                case IConvertible c:
                    try { return Convert.ToInt32(c.ToDouble(CultureInfo.InvariantCulture)); } catch { return fallback; }
                default: return fallback;
            }
        }

        public static string ToStr(object v)
        {
            v = First(v);
            return v?.ToString();
        }

        // Lua multi-returns can arrive as a list; the first value is the one we want.
        private static object First(object v)
        {
            if (v is string) return v;
            if (v is IList list) return list.Count > 0 ? list[0] : null;
            return v;
        }
    }
}
