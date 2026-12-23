// Player-facing rules, as this app plays them. Each section: { title, items }
// where an item is a paragraph string, { list: [...] }, or { table: { head, rows } }.
// **bold** marks game terms. Keep both languages in step with CLAUDE.md.

export const RULES = {
  hu: [
    {
      title: 'Áttekintés',
      items: [
        '3 játékos játszik (4 főnél az osztó kimarad, és — ha a házigazda engedi — a többiek lapjait nézi; bárki elrejtheti előle a sajátját). 32 lapos magyar kártya: **Makk**, **Zöld**, **Piros**, **Tök**; lapértékek: Ász, Király, Felső, Alsó, 10, 9, 8, 7.',
        'Minden leosztásban egy **felvevő** játszik a két **védő** ellen. A felvevő **bemond** valamit (pl. Parti, Ulti, Betli), és pénzt nyer vagy veszít a két védőtől aszerint, hogy teljesíti-e.',
      ],
    },
    {
      title: 'Lapok erőssége és pontok',
      items: [
        { list: [
          '**Adus játékban:** Ász > 10 > Király > Felső > Alsó > 9 > 8 > 7.',
          '**Adu nélkül (Betli, színtelen Durchmars):** Ász > Király > Felső > Alsó > 10 > 9 > 8 > 7.',
          'Az ászok és tízesek 10-10 pontot érnek, az utolsó ütés további 10-et: összesen 90 pont. A talonban maradt ász/tízes a védőké.',
        ] },
      ],
    },
    {
      title: 'Licit',
      items: [
        'Az osztótól jobbra ülő 12 lapot kap: lerak 2 lapot (ez a **talon**), és bemond legalább egy Partit. Utána sorban mindenki **passzolhat**, vagy **felveheti a talont**, lerakhat 2 lapot és magasabbat mondhat.',
        'A licit akkor ér véget, ha a legutolsó bemondás után mindenki passzolt. A legmagasabb bemondó a felvevő. Normál (nem piros) bemondásnál az adu színét a felvevő az első lap kihívásakor nevezi meg.',
        'A bemondások értéke dönt (piros = dupla). Egyenlő értéknél a **kevesebb mondásból álló** bemondás az erősebb (pl. a Betli [5] erősebb, mint az Ulti+Parti [4+1]).',
      ],
    },
    {
      title: 'Bemondások',
      items: [
        { table: { head: ['Mondás', 'Érték', 'Mikor nyer a felvevő'], rows: [
          ['Parti', '1', 'Több pontja van (ütések + jelentések), mint a védőknek. Aki eléri a 100-at, annak dupláz.'],
          ['Ulti', '4', 'Az utolsó ütést az adu hetessel viszi.'],
          ['Négy ász', '4', 'Mind a négy ászt ő üti.'],
          ['40-100', '4', 'Az adu király+felső (40) mellett legalább 100 pontot gyűjt.'],
          ['20-100', '8', 'Egy nem adu király+felső (20) mellett legalább 100 pontot gyűjt.'],
          ['Durchmars', '6', 'Mind a 10 ütést elviszi (terítve 12).'],
          ['Betli', '5', 'Egy ütést sem visz (adu nélkül). Piros betli 10, terített betli 20.'],
          ['Színtelen durchmars', '12', 'Minden ütés, adu nélkül (terítve 24).'],
        ] } },
        '**Piros** (kőr adu) minden adus mondást dupláz. Az adus mondások összevonhatók (pl. Ulti + Négy ász); a Parti csak akkor jár mellé, ha minden mondás Ulti vagy Négy ász. 40-100 és 20-100 nem mondható egyszerre; a Betli nem vonható össze semmivel.',
        '**Terített** bemondásnál az első ütés után mindenki lapjai felfordulnak.',
      ],
    },
    {
      title: 'Lejátszás',
      items: [
        { list: [
          'A felvevő hív először; a játék az óramutatóval ellentétesen halad.',
          'Színre színt kell tenni; ha nincs, adut; és ha lehet, felül kell ütni.',
          'Ultit vállaló felvevő az adu 7-est csak kényszerből teheti ki — ha az az egyetlen szabályos lapja.',
          'A tiszta Betli azonnal véget ér, ha a felvevő üt; a tiszta Durchmars, ha a védők ütnek.',
        ] },
      ],
    },
    {
      title: 'Jelentés (20 / 40)',
      items: [
        'Parti-s bemondásnál bárki **jelenthet** a saját első lapjával: király+felső párost adu színben 40-et, más színben 20-at ér, és az illető oldal pontjaihoz adódik (ha üt legalább egyet). Csak az értéket jelentik be, a színt nem. 40-100 / 20-100 bemondásnál a szükséges pár magától beszámít.',
      ],
    },
    {
      title: 'Kontra',
      items: [
        'Minden mondás külön **kontrázható** (duplázható). Teljes kézben a védők az **első lapjukkal** kontrázhatnak. Az első ütés után **kontra-egyeztetés** jön: a felvevő **rekontrázhat**, majd a védők **szubkontrázhatnak**, és így tovább, amíg valaki azt nem mondja: **Mehet**. Utána a kontra már nem változik.',
        'Félkézben (lásd lent) a licit alatt is lehet kontrázni, és ott minden kontra **négyszerez**.',
        '**Ellen ulti / Ellen négy ász:** ha a felvevő nem mondta, a védők mondhatják maguknak, kétszeres értékkel. A bukott ellen ulti duplán fizet.',
      ],
    },
    {
      title: 'Különleges esetek',
      items: [
        { list: [
          '**Elveszített ulti** duplán fizet.',
          '**Csendes ulti:** ha nem mondtak ultit, de valaki az utolsó ütést az adu hetessel viszi, az fél ulti értékű (félkézben teljes).',
          '**Bedobom:** a felvevő bármikor feladhatja; minden mondás elveszett. Ha a kéz már elindult, a védők feltételt szabhatnak: **csak százzal** (parti-s játék, ha jelentettek), **csak csendes ultival** (aduval játszott, ulti nélküli játék, amíg az adu hetes nincs kint) vagy **csak ellen ultival**. A felvevő elfogadja, vagy lejátssza a kezet.',
          '**Nincs több ütés / Kimutattom:** ütések között a felvevő megmutathatja a lapjait; ha mindkét védő elfogadja, a maradék ütések az övéi (Betlinél: nem üt többet).',
        ] },
      ],
    },
    {
      title: 'Félkezes',
      items: [
        'Először mindenki 5 lapot kap, és ezekből licitál (az adu színét itt rögtön meg kell nevezni). Az itt nyert bemondás **négyszeres** értékű. Ha kétszer körbe mindenki passzol, újraosztás jön, és a leosztás értéke duplázódik (vagy a tripla opcióval ×3, ×5, ×7…).',
        'Utána jön a többi lap: a nyertes 12-re, a többiek 10-re egészítenek ki. A nyertes lerakja a talont, és **hozzámondhat** (Ulti, Négy ász, 40-100, 20-100, Durchmars — ezek kétszeresek). Ezután teljes kézben folytatódik a licit, ahol bárki felülmondhat.',
      ],
    },
    {
      title: 'Buli és kötelező mondások',
      items: [
        'A **buli** több leosztásból áll (alapból 18, négy főnél 24). Csak a felvevő saját eredménye számít. A buli végén az első **prémiumot** kap, az utolsó ugyanannyit fizet.',
        '**Kötelező mondások:** a buli alatt mindenkinek félkézben mondania kell egy **Ultit** (legfeljebb 3 aduval) és egy **Betlit vagy 40-100-at**. Aki nem teljesíti, büntetést fizet (alapból 220 / 110). A kötelezőt teljesítő (félkezes) betlit a védőknek kötelező kontrázni vagy felülmondani — ha az első védő kontráz, a második kontrája automatikus.',
        '**Elszámolás:** a buli végén a pontkülönbségekből a tét alapján kijön, ki kinek mennyit fizet. A tétet és a pénznemet ott még módosítani lehet; a **Lezárás** után nem indítható új buli.',
      ],
    },
  ],

  en: [
    {
      title: 'Overview',
      items: [
        '3 players (with 4, the dealer sits each hand out and — if the host allows it — watches the others\' cards; anyone can hide theirs). 32-card Hungarian deck: **Makk** (acorns), **Zöld** (leaves), **Piros** (hearts), **Tök** (bells); ranks Ace, King, Over (Felső), Under (Alsó), 10, 9, 8, 7.',
        'Each hand one **declarer** (felvevő) plays against two **defenders**. The declarer **announces** a contract (e.g. Parti, Ulti, Betli) and wins or loses money from both defenders depending on whether they make it. Game terms are kept in Hungarian.',
      ],
    },
    {
      title: 'Card order and points',
      items: [
        { list: [
          '**With trumps:** Ace > 10 > King > Over > Under > 9 > 8 > 7.',
          '**Without trumps (Betli, no-trump Durchmars):** Ace > King > Over > Under > 10 > 9 > 8 > 7.',
          'Aces and tens are worth 10 points each, the last trick another 10: 90 in total. Aces/tens left in the talon count for the defenders.',
        ] },
      ],
    },
    {
      title: 'Bidding',
      items: [
        'The player to the dealer\'s right gets 12 cards: they put down 2 (the **talon**) and announce at least a Parti. Then in turn each player may **pass** (Passz), or **pick up the talon**, put down 2 cards and announce something higher.',
        'Bidding ends when everyone has passed after the last announcement; the highest bidder is the declarer. For a normal (non-red) contract the declarer names the trump suit when leading the first card.',
        'Contracts rank by value (red = double). On equal value the one with **fewer sayings** is stronger (e.g. Betli [5] beats Ulti+Parti [4+1]).',
      ],
    },
    {
      title: 'Contracts',
      items: [
        { table: { head: ['Saying', 'Value', 'The declarer wins if…'], rows: [
          ['Parti', '1', 'they score more (tricks + marriages) than the defenders. Reaching 100 doubles it for that side.'],
          ['Ulti', '4', 'they win the last trick with the 7 of trumps.'],
          ['Négy ász', '4', 'they capture all four aces.'],
          ['40-100', '4', 'with the trump King+Over (40) they reach at least 100 points.'],
          ['20-100', '8', 'with a non-trump King+Over (20) they reach at least 100 points.'],
          ['Durchmars', '6', 'they take all 10 tricks (open: 12).'],
          ['Betli', '5', 'they take no trick at all (no trumps). Red betli 10, open betli 20.'],
          ['No-trump Durchmars', '12', 'all tricks, no trumps (open: 24).'],
        ] } },
        '**Piros** (hearts as trump) doubles every trump saying. Trump sayings combine (e.g. Ulti + Négy ász); a Parti comes with them only if every saying is Ulti or Négy ász. 40-100 and 20-100 can\'t be combined; Betli combines with nothing.',
        '**Terített** (open) contracts turn every hand face up after the first trick.',
      ],
    },
    {
      title: 'Play',
      items: [
        { list: [
          'The declarer leads first; play goes anticlockwise.',
          'You must follow suit; if you can\'t, you must play a trump; and you must beat the trick if you can.',
          'A declarer playing an Ulti may play the trump 7 only when forced — when it is their only legal card.',
          'A plain Betli ends as soon as the declarer takes a trick; a plain Durchmars as soon as a defender does.',
        ] },
      ],
    },
    {
      title: 'Marriages (Jelentés: 20 / 40)',
      items: [
        'In contracts with a Parti, anyone may announce a **jelentés** with their own first card: King+Over of trumps is 40, of another suit 20, added to that side\'s points (if it takes at least one trick). Only the value is announced, not the suit. In 40-100 / 20-100 the required pair is counted automatically.',
      ],
    },
    {
      title: 'Kontra (doubling)',
      items: [
        'Every saying can be **kontra**\'d (doubled) on its own. In a full hand the defenders double with their **first card**. After the first trick comes a **negotiation**: the declarer may **Rekontra**, then the defenders **Szubkontra**, and so on until a side says **Mehet** ("go on"). After that the doubling is fixed.',
        'In félkéz (see below) you can also double during bidding, and each such kontra **quadruples**.',
        '**Ellen ulti / Ellen négy ász:** if the declarer didn\'t say it, the defenders may claim it for themselves at double value. A failed ellen ulti pays double.',
      ],
    },
    {
      title: 'Special cases',
      items: [
        { list: [
          'A **lost Ulti** pays double.',
          '**Csendes ulti** (silent ulti): if no ulti was announced but someone wins the last trick with the 7 of trumps, it is worth half an ulti (a full one in félkéz).',
          '**Bedobom** (concede): the declarer may give up at any time; every saying is lost. Once play has begun the defenders may set a condition: **only with 100** (a Parti contract, if they announced a jelentés), **only with csendes ulti** (a trump contract without a declared ulti, while the trump 7 is still out) or **only with ellen ulti**. The declarer accepts or plays the hand out.',
          '**Nincs több ütés / Kimutattom** (claim): between tricks the declarer may show their cards; if both defenders accept, the remaining tricks are theirs (in Betli: they take no more).',
        ] },
      ],
    },
    {
      title: 'Félkezes (half-hand)',
      items: [
        'Everyone first gets 5 cards and bids on those (naming the trump suit straight away). A contract won here is worth **four times** as much. If everyone passes twice round, the cards are redealt and the hand\'s value doubles (or ×3, ×5, ×7… with the tripla option).',
        'Then the rest is dealt: the winner up to 12, the others to 10. The winner puts down the talon and may **add sayings** (hozámondás: Ulti, Négy ász, 40-100, 20-100, Durchmars — worth double). Bidding then continues with full hands, where anyone may outbid.',
      ],
    },
    {
      title: 'Buli and required sayings',
      items: [
        'A **buli** is a series of hands (18 by default, 24 with four players). Only each declarer\'s own result counts. At the end the leader receives a **premium** and the last player pays the same.',
        '**Kötelező mondások** (required sayings): during a buli everyone must announce, in félkéz, one **Ulti** (with at most 3 trumps) and one **Betli or 40-100**. Anyone who doesn\'t pays a penalty (220 / 110 by default). The (félkéz) betli that completes a requirement must be doubled or outbid by the defenders — once the first defender kontras, the second one\'s kontra is automatic.',
        '**Elszámolás** (settlement): at the end of a buli the point differences and the stake give who pays whom. The stake and currency can still be changed there; after **Lezárás** (close) no new buli can start.',
      ],
    },
  ],
}
