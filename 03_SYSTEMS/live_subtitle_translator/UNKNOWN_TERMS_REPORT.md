# ライブ字幕翻訳ツール 未知語ログ集計レポート

※ 本レポートは `report_unknown_terms.py`（`glossary.json` 登録済み語を除外した集計ロジック）をベースに、縮約形（I'm, I'll, It's 等）と一般英単語を除外し、LoL関連・固有名詞を優先して上位100語を抽出したものです。

- **ログ総件数**: 993件
- **集計期間**: 2026-12-18 22:13:09 JST 〜 2026-12-19 05:32:55 JST
- **集計対象**: LoL関連・固有名詞優先 上位100語

## 辞書追加済み（2026-12-19）

以下の10件を `glossary.json` へ追加済みです。

- `Rift` → リフトヘラルド（`terms`）
- `Dragon` → ドラゴン（`terms`）
- `Raptors` → ラプター（`terms`）
- `Dive` → タワーダイブ（`terms`）
- `Priority` → 主導権（`terms`）
- `Wave` → ウェーブ（`terms`）
- `Lilia` → リリア（`champions`）
- `Darkseal` → ダークシール（`items`）
- `Ultimates` → アルティメット（`terms`）
- `Liandry` → ライアンドリーの仮面（`items`）

### 追加済み（第2弾: 20件 / 2026-12-19）

- `Evelyn` → イブリン（`champions`）
- `Crab` → スカトルクラブ（`terms`）
- `Gribbies` → ヴォイドグラブ（`terms`）
- `Grubbies` → ヴォイドグラブ（`terms`）
- `Jace` → ジェイス（`champions`）
- `Echo` → エコー（`champions`）
- `Niko` → ニーコ（`champions`）
- `Scaling` → スケーリング（`terms`）
- `Sidelane` → サイドレーン（`terms`）
- `Hecrem` → ヘカリム（`champions`）
- `Kazix` → カ＝ジックス（`champions`）
- `Lily` → リリア（`champions`）
- `Lili` → リリア（`champions`）
- `Thalia` → タリヤ（`champions`）
- `Sivana` → シヴァーナ（`champions`）
- `Midlaner` → ミッドレーナー（`terms`）
- `Smites` → スマイト（`terms`）
- `Zara` → ザイラ（`champions`）
- `Rukong` → ウーコン（`champions`）
- `Etrox` → エイトロックス（`champions`）

## 出現回数 上位100語（縮約形・一般英単語除外）

| 順位 | 語句 | 出現回数 | 例文（原文 / 訳文） |
| ---: | :--- | ---: | :--- |
| 1 | `OP` | 17回 | 原文: First item to spread the OP, but as well, I should've went Ratsmine but...<br>訳文: OPを広める最初のアイテムが、また、私はラツマムに行ってきましたが... |
| 2 | `LP` | 14回 | 原文: 600 LP, 1k almost actually.<br>訳文: 600 LP、1k はほとんど実際に。 |
| 3 | `AP` | 8回 | 原文: Ivern though is actually one of the biggest buffs which is that Because they increased Tempestion AP Ratio.<br>訳文: アイバーン は、実際に Tempestion AP 比率を増加させるためである最大のバフの1つです。 |
| 4 | `Canyon` | 8回 | 原文: It would be really fun queuing up against Canyon or something.<br>訳文: キャニオンや何かに気づくことは本当に楽しいでしょう。 |
| 5 | `AD` | 6回 | 原文: And I do note, so I have to play Midlaner or AD Carry, I've...<br>訳文: そして、私は注意して、私はミランヤやアド・キャリーをプレイしなければならないので、私は... |
| 6 | `League` | 6回 | 原文: I'm playing Europe League NA server, yes.<br>訳文: 私はヨーロッパのリーグNAサーバーを再生しています, はい. |
| 7 | `Midland` | 5回 | 原文: Okay, you see Midland here?<br>訳文: ここのミッドランドは見ますか? |
| 8 | `Emerald` | 5回 | 原文: A Heartstrip Plano 1 Emerald 4, what can you do if you're a Heartstrip Plano 1 Emerald 4?<br>訳文: ハートストリッププラノ1エメラルド4、ハートストリッププラノ1エメラルド4なら何ができますか? |
| 9 | `YouTube` | 4回 | 原文: I think it should be censored to put on YouTube.<br>訳文: YouTubeに載せるのは定評があると思います。 |
| 10 | `Discord` | 4回 | 原文: Just send me this screenshot and add me on Discord and then I can give it to you.<br>訳文: このスクリーンショットを私に送信し、Discordに私を加えて、私はそれをあなたに与えることができます。 |
| 11 | `Top` | 4回 | 原文: No no no, Seraphine Top lane and because Seraphine Top lane...<br>訳文: なし、セラフィーン トップレーンとセラフィーン トップレーン... |
| 12 | `Bowling` | 4回 | 原文: And maybe look for a Bowling Blade.<br>訳文: ボウリングブレードを探し出すかも知れません。 |
| 13 | `Platinum` | 4回 | 原文: Rarsuk, Platinum, Emerald, the most important thing is to know how to th...<br>訳文: Rarsuk、プラチナ、エメラルド、最も重要なことは、どのようにして... |
| 14 | `Kiana` | 4回 | 原文: It usually been Kiana.<br>訳文: それは通常キアナです。 |
| 15 | `KLP` | 4回 | 原文: Rains, 1KLP, Unranked last season.<br>訳文: 雨, 1KLP, 未定の季節. |
| 16 | `Herald's` | 4回 | 原文: I've got my item bar spike and I'm in Rift Herald's spawn in the 40s.<br>訳文: 私は私のアイテムバーのスパイクを持っていて、私は40秒でリフトヘラルドのスポーンです。 |
| 17 | `Challenger` | 4回 | 原文: Use Challenger, use Plano, Brandy's Dice, Archive.<br>訳文: チャレンジャーを使用して、Plano、ブランディーズダイス、アーカイブを使用します。 |
| 18 | `Push` | 3回 | 原文: Use with Midland, Invade, Viego, Liandry, Rift, Split Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push.<br>訳文: 中陸、インベード、ヴィエゴ、リアンダー、リフト、スプリットプッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ。 |
| 19 | `Farm` | 3回 | 原文: And now, same thing, right? Right now, I'm not gonna compromise- Hypermise, My Farm to Help Blaners, This is the Time<br>訳文: そして、同じこと、正しいですか? 今、私は妥協しない- Hypermise、Blanersを助ける私の農場、 これは時間です |
| 20 | `Camps` | 3回 | 原文: And Etish Camps.<br>訳文: そしてエチッシュのキャンプ。 |
| 21 | `Bulldog` | 3回 | 原文: You know I should push Bulldog here.<br>訳文: ここにブルドッグをプッシュする必要があります。 |
| 22 | `Master` | 3回 | 原文: Now, Master is just people are mentally ill.<br>訳文: 今、マスターは精神的に病気です。 |
| 23 | `Evelyn` | 3回 | 原文: How can it come to change with Evelyn?<br>訳文: Evelynで変更する方法は? |
| 24 | `Blue` | 3回 | 原文: Base, Base after Blue Buff.<br>訳文: ベース、ベース後の青バフ。 |
| 25 | `Crab` | 3回 | 原文: Long Sports, and then, he can do the Crab.<br>訳文: 長いスポーツ、そして、彼はカニをすることができます。 |
| 26 | `Champions` | 3回 | 原文: Ladies and gentlemen, basically it's time to show you guys what's the best champions Champions in the latest patch which is 26.24.<br>訳文: レディースと紳士、基本的には26.24の最新のパッチで最高のチャンピオンのチャンピオンは何ですか、あなたのみんなを示す時間です。 |
| 27 | `NA` | 3回 | 原文: I'm playing Europe League NA server, yes.<br>訳文: 私はヨーロッパのリーグNAサーバーを再生しています, はい. |
| 28 | `Legends` | 3回 | 原文: Understanding every single League of Legends champion.<br>訳文: レジェンドチャンピオンの全てのリーグを理解する。 |
| 29 | `X-Factor` | 3回 | 原文: The X-Factor, yes.<br>訳文: Xファクター、はい。 |
| 30 | `HP` | 3回 | 原文: Now, around 500 HP you can leave your camp.<br>訳文: キャンプを離れることのできる約500HP。 |
| 31 | `Blackfyre` | 3回 | 原文: I think Blackfyre is cooking.<br>訳文: Blackfyreは料理だと思います。 |
| 32 | `OPG` | 2回 | 原文: I'm gonna send them my OPG.<br>訳文: OPG を送ろう |
| 33 | `Gribbies` | 2回 | 原文: Let's play for the Gribbies.<br>訳文: Gribbiesでプレイしましょう。 |
| 34 | `Blaners` | 2回 | 原文: And now, same thing, right? Right now, I'm not gonna compromise- Hypermise, My Farm to Help Blaners, This is the Time<br>訳文: そして、同じこと、正しいですか? 今、私は妥協しない- Hypermise、Blanersを助ける私の農場、 これは時間です |
| 35 | `Tower` | 2回 | 原文: We're gonna get Midnight Tower.<br>訳文: ミッドナイトタワーを手に入れよう |
| 36 | `MR` | 2回 | 原文: I mean, Katarina's Loki's taking MR, so I might...<br>訳文: つまり、カタリナ の Loki's を MR と呼んでいるので... |
| 37 | `Ash` | 2回 | 原文: But me grabbing Ash Arrow is like S tier, Seri...<br>訳文: しかし、私はアッシュアローをつかむことは、Sティア、Seriのように... |
| 38 | `Coaching` | 2回 | 原文: Let this guy sing Unit Coaching.<br>訳文: この男がユニットコーチングを歌うようにしましょう。 |
| 39 | `Base` | 2回 | 原文: Base, Base after Blue Buff.<br>訳文: ベース、ベース後の青バフ。 |
| 40 | `Carry` | 2回 | 原文: And, tomorrow we're gonna go back to Mid-Edit Carry, because next...<br>訳文: そして、明日は、次のので、ミッド編集キャリーに戻るつもりです... |
| 41 | `Jace` | 2回 | 原文: I mean, think from Camille's perspective, right? Jace?<br>訳文: つまり、カミールの観点から考えてみると? ジェイス? |
| 42 | `Krabby` | 2回 | 原文: If I can get a Krabby Patty, I should be able to.<br>訳文: クラビー・パティを手に入れることができれば、できるはず。 |
| 43 | `Mid` | 2回 | 原文: Bult of Mid lane has Mid lane Priority, so...<br>訳文: 中車線のBultは、中 レーン主導権 なので... |
| 44 | `Lane` | 2回 | 原文: Should we see Top Lane? Okay, he dies here like a piggy.<br>訳文: トップレーンを見る必要がありますか? では、ハギーのように死ぬ。 |
| 45 | `Plate` | 2回 | 原文: And that is Jujro Plate, that's how we get the...<br>訳文: そして、それはジュロプレートです、それは我々が得る方法です... |
| 46 | `Diamond` | 2回 | 原文: Cause I've had actually this amount of- They're not people in Diamond Emeralds, and they all climb to Moth...<br>訳文: 私は実際にこの量を持っていた原因- ダイヤモンドエメラルドの人々ではない、そして彼らはすべてのMothに登る... |
| 47 | `Echo` | 2回 | 原文: Aegis, Echo, Wukong, Shaken Nerves.<br>訳文: Aegis、Echo、ウーコン、Shaken Nerves。 |
| 48 | `Niko` | 2回 | 原文: The buffs, Ivern, Niko, Nocturne, Rom...<br>訳文: バフス、アイバーン、ニコ、ノクターン、ローム... |
| 49 | `Scaling` | 2回 | 原文: AD Scaling, Noxious Buffs,<br>訳文: ADスケーリング、Noxious Buffs、 |
| 50 | `Noxious` | 2回 | 原文: AD Scaling, Noxious Buffs,<br>訳文: ADスケーリング、Noxious Buffs、 |
| 51 | `Buffs` | 2回 | 原文: AD Scaling, Noxious Buffs,<br>訳文: ADスケーリング、Noxious Buffs、 |
| 52 | `Champion` | 2回 | 原文: How the Midi Champion.<br>訳文: ミディ・チャンピオン |
| 53 | `NPCs` | 2回 | 原文: If my teammates are complete NPCs and I have to carry them.<br>訳文: チームメイトが NPC を完成させれば、それを運ぶ必要があります。 |
| 54 | `LOL` | 2回 | 原文: Riven be like, LOL.<br>訳文: リヴェン 様、LOL. |
| 55 | `MMR` | 2回 | 原文: I'm not losing MMR, I'm not so sure.<br>訳文: 私はMMRを失っていないので、私はそう確信していません。 |
| 56 | `Sidelane` | 2回 | 原文: Well, follow them on Sidelane.<br>訳文: まあ、サイドレーンでフォローしてください。 |
| 57 | `Hecrem` | 2回 | 原文: I played one Hecrem game, it's a-<br>訳文: Hecrem を 1 回プレイしました。 |
| 58 | `Kazix` | 2回 | 原文: Why is there a Kazix?<br>訳文: なぜKazixはありますか? |
| 59 | `Red` | 2回 | 原文: I'm taking one Red Wolf. I'm playing with the team.<br>訳文: レッド・オオカミを1個服用しています。 チームで遊んでいます。 |
| 60 | `Torch` | 2回 | 原文: Torch me, Torch me, Torch me, Torch me! There is little...<br>訳文: トーチ、トーチ、トーチ、トーチ 少し... |
| 61 | `LPC` | 2回 | 原文: It's Horrible LPC Rea-<br>訳文: それは恐ろしいLPC Reaです- |
| 62 | `Void` | 2回 | 原文: Okay, the Void is unlimited, but I've been...<br>訳文: まあ、Voidは無制限ですが... |
| 63 | `Lily` | 2回 | 原文: But why is Lily better than Elise here chat?<br>訳文: しかし、なぜLilyがエリスよりも優れているのでしょうか? |
| 64 | `Thalia` | 2回 | 原文: If Thalia didn't shut down playing, I would not do this.<br>訳文: もしタリアが演奏をシャットダウンしなかったら、そうしない。 |
| 65 | `Lili` | 2回 | 原文: Don't worry, you all are playing skill matchup, Lili against Hector.<br>訳文: 心配しないでください、あなたはすべてのスキルマッチアップを再生しています, ヘリコプターに対するリリー. |
| 66 | `Spike` | 1回 | 原文: Probably Spike.<br>訳文: おそらくスパイク。 |
| 67 | `Sivana` | 1回 | 原文: Sivana, just be Sivana honestly.<br>訳文: シヴァナ、ちょうどシヴァナ正直です。 |
| 68 | `Rocket` | 1回 | 原文: I mean, I'm going for a bit of damage. I mean, usually Rocket Belt first.<br>訳文: とはいえ、私は少しのダメージを受けます。 私は、通常、ロケットベルトが最初に意味します。 |
| 69 | `Belt` | 1回 | 原文: I mean, I'm going for a bit of damage. I mean, usually Rocket Belt first.<br>訳文: とはいえ、私は少しのダメージを受けます。 私は、通常、ロケットベルトが最初に意味します。 |
| 70 | `Lich` | 1回 | 原文: If you want a snowball, Lich Bandit know that, because your clear is gonna be...<br>訳文: あなたが雪だるまをしたい場合, リッチバンディットは、そのことを知っています, あなたのクリアが行くつもりだから... |
| 71 | `Grubbies` | 1回 | 原文: I wanna do the Grubbies, can you push and move?<br>訳文: 私はGrubbiesをしたいのですが、プッシュして移動できますか? |
| 72 | `Split` | 1回 | 原文: Use with Midland, Invade, Viego, Liandry, Rift, Split Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push, Slow Push.<br>訳文: 中陸、インベード、ヴィエゴ、リアンダー、リフト、スプリットプッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ、スロープッシュ。 |
| 73 | `Clutch` | 1回 | 原文: Boom, Clutch Arrow.<br>訳文: ブーム、クラッチアロー。 |
| 74 | `Timer` | 1回 | 原文: And now, same thing, right? Right now, I'm not gonna compromise- Hypermise, My Farm to Help Blaners, This is the Time Timer and basically op tempo, which also means that...<br>訳文: そして、同じこと、正しいですか? 今、私は妥協しない- Hypermise、Blanersを助ける私の農場、 これは、タイマーと基本的には反対のテンポであり、それはまたそれを意味します... |
| 75 | `Katarina's` | 1回 | 原文: I mean, Katarina's Loki's taking MR, so I might...<br>訳文: つまり、カタリナ の Loki's を MR と呼んでいるので... |
| 76 | `Reptors'` | 1回 | 原文: Wanna push Reptors' Tharts?<br>訳文: Wanna 押し Reptors' タルト? |
| 77 | `Buff` | 1回 | 原文: Base, Base after Blue Buff.<br>訳文: ベース、ベース後の青バフ。 |
| 78 | `Midlaner` | 1回 | 原文: And I do note, so I have to play Midlaner or AD Carry, I've...<br>訳文: そして、私は注意して、私はミランヤやアド・キャリーをプレイしなければならないので、私は... |
| 79 | `Aegis` | 1回 | 原文: And I'm gonna go into the Aegis Jull Trek.<br>訳文: Aegis Jull Trek に行くつもりです。 |
| 80 | `Camille's` | 1回 | 原文: I mean, think from Camille's perspective, right? Jace?<br>訳文: つまり、カミールの観点から考えてみると? ジェイス? |
| 81 | `Smites` | 1回 | 原文: Mostly because I'm playing Shyvana, having the two Smites is very good.<br>訳文: ほとんどのので、私は再生しています シヴァーナ、2つのシミを持つことは非常に良いです。 |
| 82 | `Goghlems` | 1回 | 原文: And now the Van Goghlems.<br>訳文: そして今、Van Goghlems. |
| 83 | `Echo's` | 1回 | 原文: See how my Echo's gonna run down.<br>訳文: Echo's の実行方法を参照してください。 |
| 84 | `Blanc` | 1回 | 原文: I do know that Blanc can be here, but...<br>訳文: ブランがここにあるのは知っていますが... |
| 85 | `Zara` | 1回 | 原文: I think my Zara looks a little bit pooped. I could be mistaken, but...<br>訳文: 私は私のサラは少しポップしたようです。 間違っていたのですが... |
| 86 | `Clear` | 1回 | 原文: Drop your camps. I will literally clear- Clear all my camps, before I do anything.<br>訳文: キャンプをドロップします。 私は文字通りクリア-私のキャンプをすべてクリアします。 |
| 87 | `Midlane` | 1回 | 原文: Okay, this is a small thing here, but you see this mid- Midlane Wave, I'm staying a little bit...<br>訳文: まぁ、ここは小さなことなんですが、この中は見てみると ミッドレーン・ウェーブ、少し泊まります。 |
| 88 | `Death's` | 1回 | 原文: And now I'm gonna go Death's Dance and what's the enemy team gonna do now?<br>訳文: そして今、私は行くつもりです デス ダンス と 敵のチームは今何をしますか? |
| 89 | `Dance` | 1回 | 原文: And now I'm gonna go Death's Dance and what's the enemy team gonna do now?<br>訳文: そして今、私は行くつもりです デス ダンス と 敵のチームは今何をしますか? |
| 90 | `Invaded` | 1回 | 原文: And Invaded Mutton's Camps.<br>訳文: そしてMuttonのキャンプを侵略しました。 |
| 91 | `EkkoW` | 1回 | 原文: You should run into EkkoW, did you see that? BOOM!<br>訳文: EkkoW に実行してみると、それを見るの? ブーム! |
| 92 | `Heartstrip` | 1回 | 原文: A Heartstrip Plano 1 Emerald 4, what can you do if you're a Heartstrip Plano 1 Emerald 4?<br>訳文: ハートストリッププラノ1エメラルド4、ハートストリッププラノ1エメラルド4なら何ができますか? |
| 93 | `Emeralds` | 1回 | 原文: Cause I've had actually this amount of- They're not people in Diamond Emeralds, and they all climb to Moth...<br>訳文: 私は実際にこの量を持っていた原因- ダイヤモンドエメラルドの人々ではない、そして彼らはすべてのMothに登る... |
| 94 | `Silver` | 1回 | 原文: TvF for Silver to Diamond.<br>訳文: シルバーからダイヤモンドへのTvF。 |
| 95 | `Monsters` | 1回 | 原文: Literally. This guy in the end went to Monsters and...<br>訳文: 文字通り。 終端のこの男はモンスターに行ってきました... |
| 96 | `Tempestion` | 1回 | 原文: Ivern though is actually one of the biggest buffs which is that Because they increased Tempestion AP Ratio.<br>訳文: アイバーン は、実際に Tempestion AP 比率を増加させるためである最大のバフの1つです。 |
| 97 | `ADC` | 1回 | 原文: The on-hit damage got a little bit increased as well with ADC.<br>訳文: ダメージが少し増大し、ADCも増加しました。 |
| 98 | `Rukong` | 1回 | 原文: As Rukong, they nerfed the...<br>訳文: Rukong として, 彼らは、... |
| 99 | `Etrox` | 1回 | 原文: Now, Etrox.<br>訳文: 今, Etrox. |
| 100 | `Aether` | 1回 | 原文: The main reason why I'm putting him on Aether is simply because...<br>訳文: 私はエーテルに彼を置く主な理由は、単にので... |
