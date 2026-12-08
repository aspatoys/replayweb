using System.Collections;
using System.IO;
using System.Reflection;
using System.Runtime.Loader;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using AstralParty.Toys;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Replay;

namespace ExtractGameBundle;

internal static class Program
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private static readonly JsonSerializerOptions CompactJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = false,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private static int Main(string[] args)
    {
        try
        {
            var replaywebRoot = ResolveReplayWebRoot();
            var toysSrcDir = Path.GetFullPath(Path.Combine(replaywebRoot, "..", "replaytool", "src", "AstralParty.Toys"));
            if (!Directory.Exists(toysSrcDir))
                throw new DirectoryNotFoundException($"找不到 AstralParty.Toys 源码目录：{toysSrcDir}");

            if (args.Length >= 4 && string.Equals(args[0], "--dump-golden", StringComparison.OrdinalIgnoreCase))
            {
                DumpGolden(toysSrcDir, args[1], args[2], args[3]);
                return 0;
            }

            SyncAll(replaywebRoot, toysSrcDir);
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[extract-game-bundle] FAILED: {ex}");
            return 1;
        }
    }

    private static string ResolveReplayWebRoot()
    {
        var dir = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "package.json")) &&
                Directory.Exists(Path.Combine(dir.FullName, "tools", "extract-game-bundle")))
            {
                return dir.FullName;
            }
            dir = dir.Parent;
        }

        var fromBase = new DirectoryInfo(AppContext.BaseDirectory);
        while (fromBase is not null)
        {
            if (File.Exists(Path.Combine(fromBase.FullName, "package.json")) &&
                Directory.Exists(Path.Combine(fromBase.FullName, "tools", "extract-game-bundle")))
            {
                return fromBase.FullName;
            }
            fromBase = fromBase.Parent;
        }

        throw new InvalidOperationException("无法定位 replayweb 根目录。");
    }

    private static void SyncAll(string replaywebRoot, string toysSrcDir)
    {
        var protocolDir = Path.Combine(toysSrcDir, "Protocol");
        var gameDataDir = Path.Combine(toysSrcDir, "GameData");
        var generatedDir = Path.Combine(replaywebRoot, "src", "lib", "replay-engine", "generated");
        var publicDataDir = Path.Combine(replaywebRoot, "public", "data");
        var publicAssetsDir = Path.Combine(replaywebRoot, "public", "assets");

        Directory.CreateDirectory(generatedDir);
        Directory.CreateDirectory(publicDataDir);
        Directory.CreateDirectory(publicAssetsDir);

        Console.WriteLine($"[sync] Loading protocol from {protocolDir} ...");
        var protocol = new GameProtocolContext(protocolDir);
        var gameAssembly = LoadGameAssembly(protocolDir);

        // 1. Export topologically-ordered FileDescriptorSet + CLR enum names
        var (descriptorSetBytes, fileCount, csharpEnums) = ExtractDescriptorsAndEnums(gameAssembly);
        File.WriteAllBytes(Path.Combine(publicDataDir, "descriptors.binpb"), descriptorSetBytes);
        File.WriteAllBytes(Path.Combine(generatedDir, "descriptors.binpb"), descriptorSetBytes);
        Console.WriteLine($"[sync] Exported {fileCount} FileDescriptorProtos ({descriptorSetBytes.Length:N0} B) and {csharpEnums.Count} CLR enum tables.");

        // 2. Supported game version from Version.bin
        var supportedGameVersion = ReadSupportedGameVersion(protocol, gameDataDir);
        Console.WriteLine($"[sync] SupportedGameVersion = {supportedGameVersion}");

        var protocolMeta = new
        {
            supportedGameVersion,
            messageTypes = GameProtocolContext.MessageTypes.ToDictionary(p => p.Key.ToString(), p => p.Value),
            csharpEnums
        };
        File.WriteAllText(
            Path.Combine(generatedDir, "protocol-meta.json"),
            JsonSerializer.Serialize(protocolMeta, JsonOptions),
            new UTF8Encoding(false));

        // 3. Export 4-language ConfigCatalog JSONs
        foreach (var lang in AppLanguage.Supported)
        {
            var catalog = new ConfigCatalog(protocol, gameDataDir, lang);
            var exported = ExportConfigCatalog(catalog);
            var json = JsonSerializer.Serialize(exported, CompactJsonOptions);
            File.WriteAllText(Path.Combine(generatedDir, $"gamedata.{lang}.json"), json, new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(publicDataDir, $"gamedata.{lang}.json"), json, new UTF8Encoding(false));
            Console.WriteLine($"[sync] Exported gamedata.{lang}.json ({json.Length:N0} chars).");
        }

        // 4. Sync PackedAssets + favicon/logo into public/assets and emit asset-manifest.json
        var manifest = SyncAssets(toysSrcDir, publicAssetsDir);
        File.WriteAllText(
            Path.Combine(generatedDir, "asset-manifest.json"),
            JsonSerializer.Serialize(manifest, JsonOptions),
            new UTF8Encoding(false));
        Console.WriteLine($"[sync] Synced {manifest.Count} assets into {publicAssetsDir}.");
    }

    private static Assembly LoadGameAssembly(string protocolDir)
    {
        var loaded = AssemblyLoadContext.Default.Assemblies
            .FirstOrDefault(a => string.Equals(a.GetName().Name, "AstralParty.Runtime", StringComparison.OrdinalIgnoreCase));
        if (loaded is not null) return loaded;

        var gamePath = Path.Combine(protocolDir, "AstralParty.Runtime.dll");
        return AssemblyLoadContext.Default.LoadFromAssemblyPath(gamePath);
    }

    private static (byte[] DescriptorSetBytes, int FileCount, Dictionary<string, Dictionary<string, string>> CsharpEnums)
        ExtractDescriptorsAndEnums(Assembly gameAssembly)
    {
        var visited = new HashSet<string>(StringComparer.Ordinal);
        var orderedDescriptors = new List<object>();
        var csharpEnums = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);

        void VisitFileDescriptor(object? fd)
        {
            if (fd is null) return;
            var name = fd.GetType().GetProperty("Name")?.GetValue(fd) as string;
            if (string.IsNullOrWhiteSpace(name) || !visited.Add(name)) return;

            if (fd.GetType().GetProperty("Dependencies")?.GetValue(fd) is IEnumerable deps)
            {
                foreach (var dep in deps) VisitFileDescriptor(dep);
            }

            orderedDescriptors.Add(fd);
            CollectEnumsFromFileDescriptor(fd, csharpEnums);
        }

        Type[] allTypes;
        try
        {
            allTypes = gameAssembly.GetTypes();
        }
        catch (ReflectionTypeLoadException ex)
        {
            allTypes = ex.Types.Where(t => t is not null).Cast<Type>().ToArray();
        }

        foreach (var type in allTypes.OrderBy(t => t.FullName, StringComparer.Ordinal))
        {
            var prop = type.GetProperty("Descriptor", BindingFlags.Public | BindingFlags.Static);
            if (prop is null) continue;
            if (prop.PropertyType.FullName != "Google.Protobuf.Reflection.FileDescriptor") continue;
            try
            {
                var fd = prop.GetValue(null);
                VisitFileDescriptor(fd);
            }
            catch
            {
                // Ignore unrelated or broken reflection types
            }
        }

        using var ms = new MemoryStream();
        foreach (var fd in orderedDescriptors)
        {
            var serialized = fd.GetType().GetProperty("SerializedData")?.GetValue(fd);
            var bytes = serialized?.GetType().GetMethod("ToByteArray", Type.EmptyTypes)?.Invoke(serialized, null) as byte[];
            if (bytes is null || bytes.Length == 0) continue;

            // FileDescriptorSet.file is repeated FileDescriptorProto = field 1, wire type 2 => tag 0x0A
            ms.WriteByte(0x0A);
            WriteVarint(ms, (ulong)bytes.Length);
            ms.Write(bytes, 0, bytes.Length);
        }

        return (ms.ToArray(), orderedDescriptors.Count, csharpEnums);
    }

    private static void CollectEnumsFromFileDescriptor(object fd, Dictionary<string, Dictionary<string, string>> target)
    {
        if (fd.GetType().GetProperty("EnumTypes")?.GetValue(fd) is IEnumerable topEnums)
        {
            foreach (var enumDesc in topEnums) RecordEnumDescriptor(enumDesc, target);
        }
        if (fd.GetType().GetProperty("MessageTypes")?.GetValue(fd) is IEnumerable topMessages)
        {
            foreach (var msgDesc in topMessages) CollectEnumsFromMessageDescriptor(msgDesc, target);
        }
    }

    private static void CollectEnumsFromMessageDescriptor(object msgDesc, Dictionary<string, Dictionary<string, string>> target)
    {
        if (msgDesc.GetType().GetProperty("EnumTypes")?.GetValue(msgDesc) is IEnumerable nestedEnums)
        {
            foreach (var enumDesc in nestedEnums) RecordEnumDescriptor(enumDesc, target);
        }
        if (msgDesc.GetType().GetProperty("NestedTypes")?.GetValue(msgDesc) is IEnumerable nestedMessages)
        {
            foreach (var nested in nestedMessages) CollectEnumsFromMessageDescriptor(nested, target);
        }
    }

    private static void RecordEnumDescriptor(object enumDesc, Dictionary<string, Dictionary<string, string>> target)
    {
        var fullName = enumDesc.GetType().GetProperty("FullName")?.GetValue(enumDesc) as string;
        var clrType = enumDesc.GetType().GetProperty("ClrType")?.GetValue(enumDesc) as Type;
        if (string.IsNullOrWhiteSpace(fullName) || clrType is null || !clrType.IsEnum) return;

        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var val in Enum.GetValues(clrType))
        {
            var num = Convert.ToInt32(val).ToString();
            map[num] = val.ToString() ?? num;
        }
        target[fullName] = map;
    }

    private static string ReadSupportedGameVersion(GameProtocolContext protocol, string gameDataDir)
    {
        var path = Path.Combine(gameDataDir, "Version.bin");
        if (!File.Exists(path)) return "";
        var config = protocol.Decode("VersionConfigure", File.ReadAllBytes(path));
        var dataDict = GetProp(config, "DataDict");
        if (dataDict is IEnumerable entries)
        {
            foreach (var entry in entries)
            {
                var key = Convert.ToInt32(GetProp(entry, "Key") ?? 0);
                if (key != 1) continue;
                var value = GetProp(entry, "Value");
                var app = GetProp(value, "AppVersion")?.ToString() ?? "";
                var res = GetProp(value, "ResVersion")?.ToString() ?? "";
                if (app.Length > 0 && res.Length > 0) return $"{app}-{res}";
            }
        }
        return "";
    }

    private static object ExportConfigCatalog(ConfigCatalog catalog)
    {
        T ReadField<T>(string name)
        {
            var field = typeof(ConfigCatalog).GetField(name, BindingFlags.NonPublic | BindingFlags.Instance)
                ?? throw new InvalidOperationException($"ConfigCatalog 缺少字段 {name}");
            return (T)field.GetValue(catalog)!;
        }

        var characters = ReadField<Dictionary<int, string>>("_characters");
        var characterNicks = ReadField<Dictionary<int, string>>("_characterNicks");
        var maps = ReadField<Dictionary<int, string>>("_maps");
        var monsters = ReadField<Dictionary<int, string>>("_monsters");
        var items = ReadField<Dictionary<int, string>>("_items");
        var cards = ReadField<Dictionary<int, string>>("_cards");
        var events = ReadField<Dictionary<int, (string Name, string Description)>>("_events");
        var skills = ReadField<Dictionary<int, (string Name, string Description)>>("_skills");
        var buffs = ReadField<Dictionary<int, (string Name, string Description, string Icon)>>("_buffs");
        var lands = ReadField<Dictionary<int, (string Name, string Description, string Icon)>>("_lands");
        var achievements = ReadField<Dictionary<int, string>>("_achievements");
        var playerLevels = ReadField<Dictionary<int, int>>("_playerLevels");
        var relics = ReadField<Dictionary<int, (string Name, string Quality)>>("_relics");
        var cardAssets = ReadField<Dictionary<int, string[]>>("_cardAssets");
        var characterAssets = ReadField<Dictionary<int, string[]>>("_characterAssets");
        var mapAssets = ReadField<Dictionary<int, string[]>>("_mapAssets");
        var monsterAssets = ReadField<Dictionary<int, string[]>>("_monsterAssets");
        var relicAssets = ReadField<Dictionary<int, string[]>>("_relicAssets");
        var bossMonsters = ReadField<HashSet<int>>("_bossMonsters");

        return new
        {
            language = catalog.Language,
            characters = characters.ToDictionary(p => p.Key.ToString(), p => p.Value),
            characterNicks = characterNicks.ToDictionary(p => p.Key.ToString(), p => p.Value),
            maps = maps.ToDictionary(p => p.Key.ToString(), p => p.Value),
            monsters = monsters.ToDictionary(p => p.Key.ToString(), p => p.Value),
            items = items.ToDictionary(p => p.Key.ToString(), p => p.Value),
            cards = cards.ToDictionary(p => p.Key.ToString(), p => p.Value),
            events = events.ToDictionary(p => p.Key.ToString(), p => new { name = p.Value.Name, description = p.Value.Description }),
            skills = skills.ToDictionary(p => p.Key.ToString(), p => new { name = p.Value.Name, description = p.Value.Description }),
            buffs = buffs.ToDictionary(p => p.Key.ToString(), p => new { name = p.Value.Name, description = p.Value.Description, icon = p.Value.Icon }),
            lands = lands.ToDictionary(p => p.Key.ToString(), p => new { name = p.Value.Name, description = p.Value.Description, icon = p.Value.Icon }),
            achievements = achievements.ToDictionary(p => p.Key.ToString(), p => p.Value),
            playerLevels = playerLevels.ToDictionary(p => p.Key.ToString(), p => p.Value),
            relics = relics.ToDictionary(p => p.Key.ToString(), p => new
            {
                name = p.Value.Name,
                rawQuality = p.Value.Quality,
                quality = catalog.RelicQuality(p.Key)
            }),
            cardAssets = cardAssets.ToDictionary(p => p.Key.ToString(), p => p.Value),
            characterAssets = characterAssets.ToDictionary(p => p.Key.ToString(), p => p.Value),
            mapAssets = mapAssets.ToDictionary(p => p.Key.ToString(), p => p.Value),
            monsterAssets = monsterAssets.ToDictionary(p => p.Key.ToString(), p => p.Value),
            relicAssets = relicAssets.ToDictionary(p => p.Key.ToString(), p => p.Value),
            bossMonsters = bossMonsters.OrderBy(id => id).ToArray()
        };
    }

    private static Dictionary<string, string> SyncAssets(string toysSrcDir, string publicAssetsDir)
    {
        var packedRoot = Path.Combine(toysSrcDir, "PackedAssets");
        var manifest = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var file in Directory.EnumerateFiles(packedRoot, "*", SearchOption.AllDirectories))
        {
            var ext = Path.GetExtension(file);
            if (!ext.Equals(".webp", StringComparison.OrdinalIgnoreCase) &&
                !ext.Equals(".png", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            var rel = Path.GetRelativePath(packedRoot, file).Replace('\\', '/');
            var dest = Path.Combine(publicAssetsDir, rel.Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            File.Copy(file, dest, overwrite: true);

            var folderAndStem = Path.ChangeExtension(rel, null)!.Replace('\\', '/').ToLowerInvariant();
            if (!manifest.ContainsKey(folderAndStem))
            {
                manifest[folderAndStem] = "/assets/" + EncodePath(rel);
            }
        }

        // Copy brand icon used in header/favicon
        var webUiImages = Path.Combine(toysSrcDir, "WebUI", "images");
        foreach (var fileName in new[] { "UT_AccountHeadShot_70902.ico", "UT_AccountHeadShot_70902.webp" })
        {
            var src = Path.Combine(webUiImages, fileName);
            if (File.Exists(src))
            {
                File.Copy(src, Path.Combine(publicAssetsDir, fileName), overwrite: true);
            }
        }

        return manifest;
    }

    private static void DumpGolden(string toysSrcDir, string replayPath, string lang, string outputPath)
    {
        var analyzer = new ReplayAnalyzer(
            toysSrcDir,
            Path.Combine(toysSrcDir, "Assets"),
            Array.Empty<string>(),
            useEmbeddedAssets: true,
            language: lang);

        var report = analyzer.Analyze(replayPath);
        string AssetUrl(string path)
        {
            if (EmbeddedAssetStore.TryGetRelativePath(path, out var embeddedPath))
                return "/assets/" + EncodePath(embeddedPath);
            return "";
        }

        object BuildRelic(RelicDisplay relic) => new
        {
            relic.Id,
            relic.Name,
            relic.Quality,
            image = AssetUrl(relic.ImagePath)
        };

        var payload = new
        {
            file = new { report.FileName, report.FilePath, report.FileSizeText, report.Sha256 },
            assets = report.UiAssets.ToDictionary(pair => pair.Key, pair => AssetUrl(pair.Value)),
            match = new
            {
                report.ReplayId,
                report.GameVersion,
                report.RoomId,
                report.RoomServerId,
                report.MapId,
                report.MapName,
                mapImage = AssetUrl(report.MapImagePath),
                report.MapType,
                report.Difficulty,
                report.RoundCount,
                report.TurnCount,
                report.FrameCount,
                report.CommandTypeCount,
                report.PlayerDeaths,
                report.GameProgress,
                report.GameMaxProgress,
                report.ProgressText,
                report.StartTimeText,
                report.FinishTimeText,
                report.DurationText,
                report.ResultText,
                report.WinnerText,
                report.BossName,
                report.AwardsText,
                report.WarningCount
            },
            players = report.Players.Select(x => new
            {
                x.Id,
                x.Nickname,
                x.Slot,
                x.AccountLevel,
                x.HeroId,
                x.HeroName,
                avatar = AssetUrl(x.AvatarPath),
                x.FinalStatus,
                x.Hp,
                x.MaxHp,
                x.HpText,
                x.Gold,
                x.Attack,
                x.Defense,
                x.Damage,
                x.EffectiveDamage,
                x.Injured,
                x.DamageTakenSources,
                x.Kills,
                x.Deaths,
                x.Healing,
                x.MovePoints,
                x.UsedCards,
                x.UsedSkills,
                x.TransferGold,
                x.ReceivedTransferGold,
                x.BoughtRelics,
                x.FinalBossKill,
                x.SelectedRelicCount,
                x.SelectedRelicsText,
                selectedRelics = x.SelectedRelics.Select(BuildRelic)
            }),
            performance = report.Performance.Select(x => new
            {
                x.PlayerId,
                points = x.Points,
                dice = x.Dice
            }),
            monsters = report.Monsters.Select(x => new
            {
                x.Id,
                x.HeroId,
                x.MonsterName,
                image = AssetUrl(x.ImagePath),
                x.MonsterIndex,
                x.SpawnFrameIndex,
                x.SpawnRound,
                x.SpawnNodeId,
                x.SpawnLandType,
                x.SpawnedOnMonsterTile,
                x.SpawnedByMonsterTile,
                x.Hp,
                x.MaxHp,
                x.Attack,
                x.Defense,
                x.LastFrameIndex,
                x.LastRound,
                x.LastNodeId,
                x.DeathFrameIndex,
                x.DeathRound,
                x.KillerId,
                x.KillerName,
                x.Status,
                x.StatusKey
            }),
            monsterTileSteps = report.MonsterTileSteps.Select(x => new
            {
                x.FrameIndex,
                x.Round,
                x.PlayerId,
                x.PlayerName,
                x.NodeId,
                x.MonsterIds,
                x.MonsterCount,
                monsterNames = x.MonsterIds.Select(id => report.Monsters.FirstOrDefault(m => m.Id == id)?.MonsterName ?? "").Where(n => n.Length > 0)
            }),
            monsterSummary = new
            {
                total = report.Monsters.Count,
                defeated = report.Monsters.Count(x => x.StatusKey == "defeated"),
                alive = report.Monsters.Count(x => x.StatusKey == "alive"),
                spawnTile = report.Monsters.Count(x => x.SpawnedOnMonsterTile),
                tileSpawned = report.Monsters.Count(x => x.SpawnedByMonsterTile),
                tileDefeated = report.Monsters.Count(x => x.SpawnedByMonsterTile && x.StatusKey == "defeated"),
                steps = report.MonsterTileSteps.Count,
                tileSteps = report.MonsterTileSteps.Count(x => x.MonsterIds.Count > 0)
            },
            events = report.Events.Select(x => new
            {
                x.FrameIndex,
                x.Round,
                x.RoundText,
                x.PlayerId,
                x.PlayerName,
                x.Type,
                x.Title,
                x.Description,
                icon = AssetUrl(x.IconPath),
                eventSelection = x.EventSelection is null ? null : new
                {
                    skillName = x.EventSelection.SkillName,
                    selectedId = x.EventSelection.SelectedId,
                    selectedName = x.EventSelection.SelectedName,
                    options = x.EventSelection.Options.Select(opt => new
                    {
                        opt.Id,
                        opt.Name,
                        opt.Description,
                        image = AssetUrl(opt.ImagePath),
                        opt.Selected
                    })
                }
            }),
            relics = report.Relics.Select(x => new
            {
                x.FrameIndex,
                x.Round,
                x.PlayerId,
                x.PlayerName,
                x.HeroName,
                x.Kind,
                x.Level,
                x.LevelText,
                x.RelicId,
                x.RelicName,
                x.Quality,
                x.OptionsText,
                x.Source,
                x.RefreshNumber,
                x.IsRefresh,
                x.RefreshText,
                image = AssetUrl(x.ImagePath),
                sourceIcon = AssetUrl(x.SourceIconPath),
                options = x.Options.Select(BuildRelic)
            }),
            timeline = new
            {
                frameCount = report.Timeline.FrameCount,
                matchStartUnix = report.Timeline.MatchStartUnix,
                matchFinishUnix = report.Timeline.MatchFinishUnix,
                rounds = report.Timeline.Rounds,
                spans = report.Timeline.Spans.Select(s => new
                {
                    s.Id,
                    s.Level,
                    s.Lane,
                    s.PlayerId,
                    s.Round,
                    s.StartFrame,
                    s.EndFrame,
                    s.Category,
                    s.Title,
                    s.Subtitle,
                    s.TimerSeconds,
                    s.TargetId,
                    s.TargetHeroId,
                    targetAvatar = AssetUrl(s.TargetAvatarPath),
                    icon = AssetUrl(s.IconPath),
                    s.IconKey
                }),
                events = report.Timeline.Events.Select(ev => new
                {
                    ev.Id,
                    ev.FrameIndex,
                    ev.CmdId,
                    ev.MessageName,
                    ev.Round,
                    ev.Lane,
                    ev.PlayerId,
                    ev.PlayerName,
                    ev.TargetId,
                    ev.TargetName,
                    ev.TargetHeroId,
                    targetAvatar = AssetUrl(ev.TargetAvatarPath),
                    ev.Category,
                    ev.IsRoutine,
                    ev.Title,
                    ev.Detail,
                    icon = AssetUrl(ev.IconPath),
                    ev.IconKey,
                    ev.SpanId,
                    ev.DamageDealt,
                    ev.EffectiveDamageDealt,
                    ev.DamageTaken,
                    ev.HealAmount,
                    ev.GoldDelta,
                    ev.TransferAmount,
                    ev.DiceValues,
                    ev.CardId,
                    ev.SkillId,
                    ev.RelicId,
                    ev.BuffId,
                    ev.LandType
                }),
                snapshots = report.Timeline.Snapshots
            },
            shops = report.Shops.Select(x => new
            {
                x.FrameIndex,
                x.Round,
                x.PlayerId,
                x.PlayerName,
                x.HeroName,
                x.ShopType,
                x.OptionsText,
                x.Price,
                x.Discount,
                x.PriceText,
                x.FreeCard,
                x.FreeCardNum,
                x.Alreadys,
                x.BuyIndices,
                x.BoughtText,
                x.PurchaseText,
                x.IsClosed,
                x.HasPurchase,
                x.SoldOutText
            }),
            frames = report.Frames.Select(x => new
            {
                x.Index,
                x.Offset,
                x.OffsetText,
                x.CmdId,
                x.MessageName,
                x.PayloadLength
            }),
            statistics = new
            {
                commands = report.CommandStats,
                actions = report.ActionStats,
                relicQualities = report.RelicQualityStats
            },
            warnings = report.Warnings
        };

        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputPath))!);
        File.WriteAllText(outputPath, JsonSerializer.Serialize(payload, JsonOptions), new UTF8Encoding(false));
        Console.WriteLine($"[golden] Wrote {outputPath} ({report.FrameCount} frames, {report.Players.Count} players).");
    }

    private static object? GetProp(object? target, string name)
        => target?.GetType().GetProperty(name, BindingFlags.Public | BindingFlags.Instance)?.GetValue(target);

    private static void WriteVarint(Stream output, ulong value)
    {
        while (value >= 0x80)
        {
            output.WriteByte((byte)((value & 0x7F) | 0x80));
            value >>= 7;
        }
        output.WriteByte((byte)(value & 0x7F));
    }

    private static string EncodePath(string relative)
        => string.Join('/', relative.Split('/').Select(Uri.EscapeDataString));
}
