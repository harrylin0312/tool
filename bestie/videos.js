const members = ['惠妍 Hyeyeon 혜연', '有智 U.Ji 유지', '多惠 Dahye 다혜', '海嶺 Haeryung 해령'];

function cameras(ids, format = '成員直拍') {
  return ids.map((id, index) => [id, format, members[index]]);
}

function musicShow(date, show, channel, stage, angles, note = '打歌舞台') {
  return {
    date: '2026-' + date,
    dateLabel: '播出',
    show,
    channel,
    title: 'Love Options (연애의 조건)',
    note,
    videos: [[stage, '播出舞台'], ...angles]
  };
}

// 待恢復公開：2026-12-07 별소리남｜Haeryung 生日驚喜（7ojPSihYep4）。
// 截至 2026-12-10，原片為私人影片，未找到公開說明或重上架。
const events = [
  {
    date: '2026-12-31', dateLabel: '播出', show: 'MBC 歌謠大祭典 · 가요대제전', channel: 'MBCkpop',
    title: 'Love Options (연애의 조건)',
    videos: [['aCNOjgjXITc', '播出舞台', null, '4:16']]
  },
  {
    date: '2026-12-30', dateLabel: '播出', show: 'SBS 演藝大賞 · 연예대상', channel: 'SBS Entertainment',
    title: 'Love Options (연애의 조건)', note: '祝賀舞台',
    videos: [['FFYEXthwB94', '播出舞台', null, '3:19']]
  },
  {
    date: '2026-12-29', dateLabel: '播出', show: 'MBC 演藝大賞 · 방송연예대상', channel: 'MBC ／ PICKCON',
    title: 'Hyeyeon、Dahye 擔任頒獎人', guests: [members[0], members[2]],
    videos: [
      ['NVNTuLE_tKo', '官方逆襲明星合輯 · 含 BESTie', null, '22:24'],
      ['25UrDCYeVQA', '紅毯合照與訪問', null, '2:03'],
    ]
  },
  {
    date: '2026-12-28', dateLabel: '預錄', show: 'MBC 歌謠大祭典 · 가요대제전', channel: '아티스트 도우미',
    title: 'U.Ji 預錄後與粉絲聊天', guests: [members[1]],
    videos: [['U4qt6AfLK6k', '下班路花絮', null, '6:29']]
  },
  {
    date: '2026-12-27', dateLabel: '演出', show: '澳門粉絲見面會 · LOVE OPTIONS', channel: '오늘의강혜연 ／ 0CCE ／ K-아카이브',
    title: 'BESTie 澳門見面會',
    videos: [
      ['Tr8Epu6UivM', '團體直拍 · Love Options 開場', null, '3:11'],
      ['yzonNLY4I3Y', '團體直拍 · Hot Baby', null, '3:20'],
      ['8GwA56CyFww', '團體直拍 · I Need You', null, '3:28'],
      ['CRFPx1ZZmos', '團體直拍 · Thank U Very Much', null, '3:21'],
      ['VBxJicHlj1k', '團體直拍 · Like a Star', null, '4:36'],
      ['chRuGCShjV8', '團體直拍 · Love Options 安可', null, '3:21'],
      ['ZjTDlQrdU2o', '直拍 · 清唱 Let It Go', members[1], '0:25'],
      ['Dy3JDm0Wo6A', '與粉絲聊天', null, '8:15'],
      ['ZUP1a5mUja8', '全員合照', null, '3:15'],
      ['VxZDOXBMAE0', '彩排直拍 · 談話＋Like a Star', members[0], '7:20'],
      ['9xsRQzfvqds', '彩排直拍 · Thank U Very Much', null, '3:38'],
    ]
  },
  {
    date: '2026-12-26', dateLabel: '播出', show: '驚人的星期六 · 第 448 集', channel: '놀라운 토요일 Amazing Saturday ／ tvN D ENT',
    title: 'Hyeyeon、Dahye、Haeryung', guests: [members[0], members[2], members[3]],
    videos: [
      ['jJuHcdFkDf4', '重組與找回音源的幕後', null, '19:00'],
      ['0mLcl9uvlM8', '點心遊戲精華', null, '18:48'],
      ['FkrXroyvtdw', 'Dahye 猜《換乘戀愛》OST', null, '9:41'],
      ['HXxWMyNblaY', 'Hyeyeon 唱〈옆집누나〉', null, '9:30'],
      ['zIJhGUVJqxs', '三人互動與 Haeryung 掀帽', null, '8:27'],
      ['mmUppLiBWf4', 'Dahye 跳 SISTAR〈Loving U〉', null, '3:57'],
    ]
  },
  {
    date: '2024-10-27', dateLabel: '播出', show: '蒙面歌王 · 복면가왕', channel: 'MBC WORLD',
    title: 'Dahye 的《蒙面歌王》舞台', guests: [members[2]], archive: true,
    videos: [
      ['PPyqzQ9cd3A', '演唱回顧', members[2], '13:59'],
    ]
  },
  {
    date: '2026-12-23', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: '東鎮經紀人的生日', guests: [members[2]],
    videos: [['rF4PD-9Frrg', '個人 Vlog', null, '19:39']]
  },
  {
    date: '2026-12-23', dateLabel: '上架', show: '酒桌 Live · 이슬라이브', channel: 'Dingo Music',
    title: 'BESTie 聖誕特輯',
    videos: [['FSBOeO6vKmI', 'Love Options／Thank U Very Much／Zzang Christmas', null, '21:21']]
  },
  {
    date: '2026-12-18', dateLabel: '播出', show: 'KBS 歌謠大祝祭 · 가요대축제', channel: 'KBS Kpop',
    title: 'Love Options (연애의 조건) feat. 全炫茂',
    videos: [
      ['THJKxDbLYYw', '播出舞台', null, '4:09'],
      ['SngTX7ysIvY', '團體全景 · K-Choreo 8K', null, '4:31'],
      ['_35ZbNSqLck', '直式直拍', members[0], '4:31'],
      ['mrR1DUWdayo', '直式直拍', members[1], '4:31'],
      ['IKIQzCH3sOs', '直式直拍', members[2], '4:31'],
      ['bkNAZs2Erfw', '直式直拍', members[3], '4:31'],
      ['4nF4suVV6pA', '臉部特寫 4K', members[0], '4:46'],
      ['Y_L2cxWmFlY', '臉部特寫 4K', members[1], '4:59'],
      ['fChrj9huy-o', '臉部特寫 4K', members[2], '5:18'],
      ['SiQ1s8YxRhI', '臉部特寫 4K', members[3], '4:57']
    ]
  },
  {
    date: '2026-12-18', dateLabel: '上架', show: '新聞播放清單 · 뉴스플레이리스트', channel: 'Channel A News',
    title: 'BESTie〈Love Options〉拿下出道首個音樂節目一位',
    videos: [['3c0YNXPdODU', '新聞報導', null, '1:28']]
  },
  {
    date: '2026-12-15', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: '回歸 BESTie 後的保養祕訣', guests: [members[2]],
    videos: [['DGZVSDPuNsU', '個人 Vlog', null, '26:47']]
  },
  {
    date: '2026-12-15', dateLabel: '播出', show: 'Melon Music Wave', channel: '오늘의강혜연',
    title: 'BESTie 音樂聊天室',
    videos: [['8-i6Vmey2Ow', '節目側錄', null, '48:41']]
  },
  {
    date: '2026-12-14', dateLabel: '上架', show: "it's Live", channel: "it's Live ／ MBCkpop",
    title: 'Love Options (연애의 조건)',
    videos: [
      ['5hd_7pI2cf4', '完整現場演唱 · 樂團版 4K', null, '4:17'],
      ['L7q0GBjRjfA', '成員直拍', members[0], '3:25'],
      ['YGautMvl7bQ', '成員直拍', members[1], '3:26'],
      ['PrbuHcA7lgA', '成員直拍', members[2], '3:29'],
      ['N5mrhjiWgq4', '成員直拍', members[3], '3:24'],
    ]
  },
  {
    date: '2026-12-14', dateLabel: '播出', show: 'ZEROBASEONE 的親密朋友 · 친한친구', channel: 'IDOL RADIO UNIVERSE',
    title: 'Dahye、Haeryung 作客 MBC 電台', guests: [members[2], members[3]],
    videos: [['213J1cLhqcY', '完整可視電台', null, '1:59:48']]
  },
  {
    date: '2026-12-14', dateLabel: '播出', show: '今天早晨我是尹尚 · 오늘 아침 윤상입니다', channel: 'MBC RADIO',
    title: 'U.Ji 談《冰雪奇緣》音樂劇', guests: [members[1]],
    videos: [['YSR8MVneYAE', '完整可視電台', null, '58:52']]
  },
  {
    date: '2026-12-11', dateLabel: '演出', show: '冰雪奇緣 · Frozen', channel: '덕플',
    title: 'U.Ji 午場謝幕', guests: [members[1]],
    videos: [['aHAKryAWL1M', '謝幕直拍', null, '2:12']]
  },
  {
    date: '2026-12-08', dateLabel: '錄製', show: 'KBS 開放音樂會 · 열린음악회', channel: 'NewsInStar',
    title: 'BESTie 錄影下班路',
    videos: [['ZVnPy3bHmsY', '下班路花絮', null, '2:42']]
  },
  {
    date: '2026-12-12', dateLabel: '上架', show: 'MBC Radio Live', channel: 'IDOL RADIO UNIVERSE',
    title: 'BESTie 歷年電台 Live 合集', archive: true,
    videos: [['UOLBrLs-Bw8', 'Single Bed／Love Options／Excuse Me', null, '9:49']]
  },
  {
    date: '2016-09-30', dateLabel: '播出', show: '正午的希望曲 · 정오의 희망곡', channel: 'IDOL RADIO UNIVERSE',
    title: 'U.Ji 訪談與現場演唱', guests: [members[1]], archive: true,
    videos: [['qK2EJJpqkk8', '電台精華', null, '11:07']]
  },
  {
    date: '2014-09-19', dateLabel: '播出', show: 'Concert Feel · 콘서트 필', channel: 'KBS 교양',
    title: 'BESTie 六首現場演唱與訪談', archive: true,
    videos: [['PHeAH7opx8k', '完整現場演唱與訪談', null, '34:54']]
  },
  {
    date: '2026-12-11', dateLabel: '上架', show: 'SBS 經典回顧', channel: 'SBS 옛날 예능 - 빽능',
    title: 'BESTie 歷年舞台與綜藝合集', archive: true,
    videos: [['awbymPtd4u0', '舞台與綜藝', null, '1:18:35']]
  },
  {
    date: '2026-12-10', dateLabel: '上架', show: 'SBS 經典回顧', channel: '스브스 예능맛집',
    title: 'BESTie 綜藝精華', archive: true,
    videos: [['VPmE_XvGaCQ', '綜藝合集', null, '17:07']]
  },
  {
    date: '2026-12-08', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: 'BESTie 打歌末放',
    videos: [['nXFUT8RsffY', '幕後 Vlog', null, '19:44']]
  },
  {
    date: '2026-12-05', dateLabel: '演出', show: 'Hyeyeon 演唱會 · 혜연이의 초대', channel: 'mang2goon ／ 떡상배 ／ 치코TV',
    title: 'BESTie 三人同台', guests: [members[0], members[2], members[3]],
    videos: [
      ['3D_6YyU5Nwc', '完整嘉賓舞台 · I Need You／Love Options', null, '19:53'],
      ['7SIO8zc-t0g', '團體直拍 · Love Options', null, '3:22'],
      ['xZsvZ0yYudg', '成員直拍 · I Need You', members[2], '3:01'],
      ['VTlKLuglJ4k', '成員直拍 · Love Options', members[2], '3:12'],
      ['xlAXv7fWyxY', '成員直拍 · Love Options', members[3], '3:41']
    ]
  },
  {
    date: '2026-11-18', dateLabel: '錄製', show: '兩點逃出 Cultwo Show · 두시탈출 컬투쇼', channel: '오늘의강혜연',
    title: '電台未播幕後②',
    videos: [['uu5Lopdo1rI', '電台幕後', null, '5:51']]
  },
  {
    date: '2026-11-22', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: 'BESTie 第二週打歌幕後', note: 'Dahye 記錄重組後第二週的音樂節目活動。原片名為「어른여자 생활 | 베스티 음방 브이로그」。',
    videos: [['o8W6FYVoaBE', '幕後 Vlog · 17:10']]
  },
  musicShow('11-22', '人氣歌謠 · Inkigayo', 'SBSKPOP X INKIGAYO', 'z00UvsqpRVw', [
    ['IcRNaHh4rZI', '團體全景 4K'],
    ...cameras(['9ssxKwwnDIc', 'zVujYDsf7DM']),
    ['sWtjZnBaQsM', '臉部特寫', members[2]],
    ['RS01eGoljUo', '臉部特寫', members[3]]
  ]),
  {
    date: '2026-11-21', dateLabel: '上架', show: '밥묵자', channel: '꼰대희',
    title: 'BESTie 全員聚餐訪談', note: '四人帶菜赴約，聊歌曲翻紅與重組經過。',
    videos: [['prw6wJGJroI', '完整節目']]
  },
  musicShow('11-20', '音樂銀行 · Music Bank', 'KBS Kpop', 'iVUTvsSFG3A', [
    ['XYk_XEzdzJo', '團體直拍 · K-Choreo 8K', null, '3:35'],
    ['Ju1Qx03u9hg', '團體一鏡到底 4K'],
    ...cameras(['EaCY-sXgchI', 'OyrJXMIJIr8', 'NBU7Ej-W1G8', '9NuKa9L4n8g'], '直式直拍'),
    ...cameras(['B-ePpVCVztc', 'z9HdEMyn3jA', 'mBIajarKjZ8', 'hMkzCr0wP8M'], '臉部特寫')
  ]),
  {
    date: '2026-11-18', dateLabel: '播出', show: '兩點逃出 Cultwo Show · 두시탈출 컬투쇼', channel: 'SBS Radio 에라오 ／ Spinel CAM',
    title: '重組後首次電台通告', note: '四人一起受訪，並現場演唱〈Love Options〉。',
    videos: [['lZVbK5Iz-_A', '完整電台節目'], ['syugNuGvOX8', '電台 Live · Love Options'],
      ['J5voShmo-Xg', '團體直拍 · Love Options', null, '3:12']]
  },
  musicShow('11-15', '人氣歌謠 · Inkigayo', 'SBSKPOP X INKIGAYO', 'kBvCCRnp8ZM', [
    ['s0Fe8Ig8-3E', '團體全景 4K'],
    ...cameras(['Fr7yEeMph4c', '9x5KwrcaOgQ', 'IihZA29d-QA', 'lP6arYLUMAM'])
  ], '第 1331 集'),
  musicShow('11-14', 'Show! 音樂中心 · Music Core', 'MBCkpop', 'yWuDTKE3gUE', [
    ['pUy86Llo-tk', '團體全景'],
    ...cameras(['5mx5_Y-lVu0', 'KWCo_DQtx4Q', 'eA0n38xl_3U', '3UyRJ7oUyUI'])
  ]),
  musicShow('11-13', '音樂銀行 · Music Bank', 'KBS Kpop', 'InaRJ8kI8qE', [
    ...cameras(['s70WVtaiMP8', 'DHcLy-kYIeA', 'TNhLxrXPQa4', 'LnqLll2mfYM'])
  ]),
  {
    date: '2026-11-10', dateLabel: '上架', show: '릴레이마이크', channel: '원마이크',
    title: '回歸舞台後的四人訪談', note: '全員聊〈Love Options〉翻紅與再登上打歌舞台。',
    videos: [['eYK7YecTeYg', '短訪談']]
  },
  {
    date: '2026-11-08', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: '從重聚到打歌的幕後', note: 'Dahye 記錄成員重聚、舞蹈影片拍攝與回歸舞台準備。',
    videos: [['fU0tybevRVs', '幕後 Vlog']]
  },
  {
    date: '2026-11-07', dateLabel: '上架', show: 'Relay Dance · 릴레이댄스', channel: 'M2',
    title: 'Love Options (연애의 조건)', note: '四人接力舞蹈。',
    videos: [['L59TW3qY8ug', '接力舞蹈 4K']]
  },
  musicShow('10-31', 'Show! 音樂中心 · Music Core', 'MBCkpop', 'o6KvKuSviA0', [
    ['ms1xrjx2ehw', '團體全景']
  ], '重組回歸特別舞台'),
  {
    date: '2026-10-29', dateLabel: '上架', show: 'Dahye 的 YouTube 頻道', channel: '다혜가다했다DAHYE',
    title: 'Love Options (연애의 조건)', note: '四人重新拍攝的 2026 年版舞蹈練習。',
    videos: [['Z-pAsnR3lsM', '舞蹈練習']]
  },
  {
    date: '2026-11-23', dateLabel: '播出', show: 'JTBC 아침&', channel: 'JTBC News',
    title: 'Hyeyeon 擔任一日氣象主播', guests: [members[0]],
    videos: [['tH25Xmh9_dI', '氣象播報']]
  },
  {
    date: '2026-11-20', dateLabel: '上架', show: 'Suit Dance · 수트댄스', channel: '1theK Originals',
    title: 'Love Options (연애의 조건)',
    videos: [['FVNI7zBuk-4', '西裝舞蹈表演 4K']]
  },
  {
    date: '2026-11-18', dateLabel: '播出', show: '裴成宰的 TEN · 배성재의 텐', channel: '배성재의 텐 (Bae_ten)',
    title: 'Hyeyeon、Haeryung 作客《Produce 1077》', guests: [members[0], members[3]],
    videos: [['IWzNzAvSDsY', '電台訪談']]
  },
  {
    date: '2026-11-13', dateLabel: '上架', show: '차오룸 第 47 集', channel: '차오루',
    title: 'Dahye、Haeryung 作客曹璐的節目', guests: [members[2], members[3]],
    videos: [['KR4dvtxslQI', '網路節目']]
  },
  {
    date: '2026-11-10', dateLabel: '播出', show: 'KBS 뉴스라인 W', channel: 'KBS News',
    title: 'Hyeyeon、Haeryung 談 BESTie 重組', guests: [members[0], members[3]],
    videos: [['7MC7PacW-7k', '新聞訪談']]
  },
  {
    date: '2026-12-03', dateLabel: '上架', show: 'Dahye 的 Vlog', channel: '다혜가다했다DAHYE',
    title: '好友結婚了，我在當偶像｜最近的日常', guests: [members[2]],
    videos: [['rMsXMwR9M6Q', '個人 Vlog · 29:40']]
  },
  {
    date: '2026-12-02', dateLabel: '播出', show: '劉 Quiz on the Block · 第 371 集', channel: 'tvN',
    title: 'BESTie 全團談重聚與歌曲翻紅',
    videos: [['_unAIkCSrWI', 'Diggle 官方長版 · 19:20']]
  },
  {
    date: '2026-11-29', dateLabel: '播出', show: '朴素賢的 Love Game · 박소현의 러브게임', channel: 'SBS Radio 에라오',
    title: 'Dahye、Haeryung 的雙人電台訪談', guests: [members[2], members[3]],
    videos: [['G0k1jkPWAmY', '完整可視電台 · 32:59']]
  },
  {
    ...musicShow('11-28', 'Show! 音樂中心 · Music Core', 'MBCkpop', '32C9ADAa4zg', []),
    videos: [
      ['32C9ADAa4zg', '播出舞台', null, '3:17'],
      ['UU82uhZcvP8', '團體全景', null, '3:30'],
      ['MuuBpxmGIoA', '成員直拍', members[1], '約 3:28'],
      ['ez5th6128No', '成員直拍', members[2], '3:30']
    ]
  },
  {
    date: '2026-11-24', dateLabel: '上架', show: 'Music Bank 出勤路 · Eye Contact Cam', channel: 'KBS WORLD English',
    title: 'BESTie 出勤路 4K',
    videos: [['J2wRZU1662g', '出勤路花絮 · 2:38']]
  },
  {
    date: '2026-11-08', dateLabel: '上架', show: 'TEXTED', channel: 'Dingo Music',
    title: 'Love Options (연애의 조건)',
    videos: [['qE-KYFwMoOc', '完整現場演唱 · 3:31']]
  },
].sort((first, second) => second.date.localeCompare(first.date));

// YouTube 公開日期。含時區的時間戳統一換算成台北日期。
const uploadDates = {
  'aCNOjgjXITc': '2026-12-31',
  'FFYEXthwB94': '2026-12-30',
  'NVNTuLE_tKo': '2026-12-30',
  '25UrDCYeVQA': '2026-12-29',
  'ZjTDlQrdU2o': '2026-12-29',
  'U4qt6AfLK6k': '2026-12-29',
  'Tr8Epu6UivM': '2026-12-27',
  'yzonNLY4I3Y': '2026-12-27',
  '8GwA56CyFww': '2026-12-27',
  'CRFPx1ZZmos': '2026-12-27',
  'VBxJicHlj1k': '2026-12-27',
  'chRuGCShjV8': '2026-12-27',
  'Dy3JDm0Wo6A': '2026-12-28',
  'ZUP1a5mUja8': '2026-12-27',
  'VxZDOXBMAE0': '2026-12-27',
  '9xsRQzfvqds': '2026-12-27',
  'jJuHcdFkDf4': '2026-12-28',
  '0mLcl9uvlM8': '2026-12-26',
  'FkrXroyvtdw': '2026-12-26',
  'HXxWMyNblaY': '2026-12-26',
  'zIJhGUVJqxs': '2026-12-26',
  'mmUppLiBWf4': '2026-12-25',
  'PPyqzQ9cd3A': '2026-12-27',
  'rF4PD-9Frrg': '2026-12-23',
  'FSBOeO6vKmI': '2026-12-23',
  'L7q0GBjRjfA': '2026-12-21',
  'YGautMvl7bQ': '2026-12-21',
  'PrbuHcA7lgA': '2026-12-21',
  'N5mrhjiWgq4': '2026-12-21',
  'THJKxDbLYYw': '2026-12-18',
  'SngTX7ysIvY': '2026-12-19',
  '_35ZbNSqLck': '2026-12-19',
  'mrR1DUWdayo': '2026-12-19',
  'IKIQzCH3sOs': '2026-12-19',
  'bkNAZs2Erfw': '2026-12-19',
  '4nF4suVV6pA': '2026-12-19',
  'Y_L2cxWmFlY': '2026-12-19',
  'fChrj9huy-o': '2026-12-19',
  'SiQ1s8YxRhI': '2026-12-19',
  '3c0YNXPdODU': '2026-12-18',
  'DGZVSDPuNsU': '2026-12-15',
  '8-i6Vmey2Ow': '2026-12-15',
  '5hd_7pI2cf4': '2026-12-14',
  '213J1cLhqcY': '2026-12-14',
  'YSR8MVneYAE': '2026-12-14',
  'aHAKryAWL1M': '2026-12-13',
  'UOLBrLs-Bw8': '2026-12-12',
  'qK2EJJpqkk8': '2026-12-12',
  'PHeAH7opx8k': '2026-12-11',
  'awbymPtd4u0': '2026-12-11',
  'VPmE_XvGaCQ': '2026-12-10',
  'ZVnPy3bHmsY': '2026-12-09',
  '7SIO8zc-t0g': '2026-12-09',
  'XYk_XEzdzJo': '2026-11-20',
  'J5voShmo-Xg': '2026-11-18',
  '32C9ADAa4zg': '2026-11-28',
  '3D_6YyU5Nwc': '2026-12-05',
  '3UyRJ7oUyUI': '2026-11-14',
  '5mx5_Y-lVu0': '2026-11-14',
  '7MC7PacW-7k': '2026-11-10',
  '9NuKa9L4n8g': '2026-11-20',
  '9ssxKwwnDIc': '2026-11-23',
  '9x5KwrcaOgQ': '2026-11-17',
  'B-ePpVCVztc': '2026-11-20',
  'DHcLy-kYIeA': '2026-11-14',
  'EaCY-sXgchI': '2026-11-20',
  'FVNI7zBuk-4': '2026-11-20',
  'Fr7yEeMph4c': '2026-11-17',
  'G0k1jkPWAmY': '2026-11-29',
  'IWzNzAvSDsY': '2026-11-18',
  'IcRNaHh4rZI': '2026-11-23',
  'IihZA29d-QA': '2026-11-17',
  'InaRJ8kI8qE': '2026-11-13',
  'J2wRZU1662g': '2026-11-24',
  'Ju1Qx03u9hg': '2026-11-20',
  'KR4dvtxslQI': '2026-11-13',
  'KWCo_DQtx4Q': '2026-11-14',
  'L59TW3qY8ug': '2026-11-07',
  'LnqLll2mfYM': '2026-11-14',
  'MuuBpxmGIoA': '2026-11-30',
  'NBU7Ej-W1G8': '2026-11-20',
  'OyrJXMIJIr8': '2026-11-20',
  'RS01eGoljUo': '2026-11-23',
  'TNhLxrXPQa4': '2026-11-14',
  'UU82uhZcvP8': '2026-11-28',
  'VTlKLuglJ4k': '2026-12-05',
  'Z-pAsnR3lsM': '2026-10-29',
  '_unAIkCSrWI': '2026-12-03',
  'eA0n38xl_3U': '2026-11-14',
  'eYK7YecTeYg': '2026-11-10',
  'ez5th6128No': '2026-11-30',
  'fU0tybevRVs': '2026-11-08',
  'hMkzCr0wP8M': '2026-11-20',
  'iVUTvsSFG3A': '2026-11-20',
  'kBvCCRnp8ZM': '2026-11-15',
  'lP6arYLUMAM': '2026-11-17',
  'lZVbK5Iz-_A': '2026-11-18',
  'mBIajarKjZ8': '2026-11-20',
  'ms1xrjx2ehw': '2026-10-31',
  'nXFUT8RsffY': '2026-12-08',
  'o6KvKuSviA0': '2026-10-31',
  'o8W6FYVoaBE': '2026-11-22',
  'pUy86Llo-tk': '2026-11-14',
  'prw6wJGJroI': '2026-11-21',
  'qE-KYFwMoOc': '2026-11-08',
  'rMsXMwR9M6Q': '2026-12-03',
  's0Fe8Ig8-3E': '2026-11-16',
  's70WVtaiMP8': '2026-11-14',
  'sWtjZnBaQsM': '2026-11-23',
  'syugNuGvOX8': '2026-11-18',
  'tH25Xmh9_dI': '2026-11-23',
  'uu5Lopdo1rI': '2026-12-05',
  'xZsvZ0yYudg': '2026-12-05',
  'xlAXv7fWyxY': '2026-12-06',
  'yWuDTKE3gUE': '2026-11-14',
  'z00UvsqpRVw': '2026-11-22',
  'z9HdEMyn3jA': '2026-11-20',
  'zVujYDsf7DM': '2026-11-23',
};
