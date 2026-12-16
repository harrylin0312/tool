const categories = {
  all: '全部',
  stage: '舞台',
  program: '節目',
  camera: '直拍',
  behind: '幕後',
  personal: '個人／小分隊',
  archive: '經典回顧'
};
const results = document.querySelector('#results');
const status = document.querySelector('#count');
const search = document.querySelector('#search');
const order = document.querySelector('#order');
const filters = document.querySelector('#filters');
const template = document.querySelector('#event');
let selected = 'all';

function categoryOf(event, format) {
  if (event.dateLabel === '播出' && event.videos[0][1] === '播出舞台') {
    return format === '播出舞台' ? 'stage' : 'camera';
  }
  if (format.includes('直拍')) return 'camera';
  if (format === '個人舞台' || format.startsWith('完整現場演唱') || format.startsWith('完整嘉賓舞台')) {
    return 'stage';
  }
  return /舞蹈|幕後|花絮|Vlog/.test(format) ? 'behind' : 'program';
}

function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[./-]/g, '').trim();
}

function createEvent(event, videos, displayDate, byUpload) {
  const fragment = template.content.cloneNode(true);
  const date = fragment.querySelector('time');
  if (displayDate) date.dateTime = displayDate;
  date.textContent = displayDate ? displayDate.replaceAll('-', '.') : '日期待確認';
  const dateLabel = fragment.querySelector('.event-date span');
  dateLabel.textContent = byUpload ? '上架' : event.dateLabel;
  if (byUpload && event.dateLabel !== '上架' && displayDate !== event.date) {
    const sameYear = event.date.slice(0, 4) === displayDate.slice(0, 4);
    const actualDate = sameYear ? event.date.slice(5) : event.date;
    dateLabel.textContent += ' ／ ' + actualDate.replaceAll('-', '/') + ' ' + event.dateLabel;
  }
  fragment.querySelector('.show-name').textContent = event.show;
  fragment.querySelector('.channel-name').textContent = event.channel;
  fragment.querySelector('h3').textContent = event.title;

  const list = fragment.querySelector('.videos');
  for (const [source, format, member, duration] of videos) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const youtubeId = /^[\w-]{11}$/.test(source) ? source : '';
    link.href = youtubeId ? 'https://www.youtube.com/watch?v=' + youtubeId : source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const label = document.createElement('span');
    label.className = 'video-label';
    label.textContent = member ? member.split(' ')[1] + ' · ' + format : format;
    if (duration) label.textContent += ' · ' + duration;
    link.setAttribute('aria-label', [event.date, event.show, event.title, label.textContent, '新分頁'].filter(Boolean).join('，'));

    const preview = document.createElement('span');
    preview.className = 'video-preview';
    if (youtubeId) {
      const thumbnail = document.createElement('img');
      const thumbnailBase = 'https://i.ytimg.com/vi/' + youtubeId + '/';
      thumbnail.alt = '';
      thumbnail.width = 320;
      thumbnail.height = 180;
      thumbnail.loading = 'lazy';
      thumbnail.decoding = 'async';
      thumbnail.addEventListener('error', () => {
        thumbnail.addEventListener('error', () => thumbnail.remove(), { once: true });
        thumbnail.src = thumbnailBase + 'hqdefault.jpg';
      }, { once: true });
      thumbnail.src = thumbnailBase + 'mqdefault.jpg';
      preview.append(thumbnail);
    } else {
      preview.textContent = new URL(link.href).hostname.replace(/^www\./, '');
      preview.style.placeContent = 'center';
    }

    link.append(preview, label);
    item.append(link);
    list.append(item);
  }
  return fragment;
}

function groupByUploadDate(videos) {
  const groups = new Map();
  for (const video of videos) {
    const date = uploadDates[video[0]] || '';
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(video);
  }
  return groups;
}

function render() {
  const words = normalize(search.value).split(/\s+/).filter(Boolean);
  const visible = [];
  let videoCount = 0;
  let eventCount = 0;
  const byUpload = order.value === 'upload';

  for (const event of events) {
    const videos = event.videos.filter(([source, format, member, duration]) => {
      const category = categoryOf(event, format);
      const matchesCategory = selected === 'all' || category === selected ||
        (selected === 'personal' && event.guests?.length) || (selected === 'archive' && event.archive);
      const metadata = normalize([
        event.date, event.date.slice(2), uploadDates[source], uploadDates[source]?.slice(2),
        event.show, event.channel, event.title,
        event.note, event.archive && categories.archive, format, duration, member, ...(event.guests || []), member && '直拍 fancam', categories[category]
      ].join(' '));
      return matchesCategory && words.every(word => metadata.includes(word));
    });
    if (!videos.length) continue;
    eventCount += 1;
    videoCount += videos.length;
    const groups = byUpload ? groupByUploadDate(videos) : [[event.date, videos]];
    for (const [date, group] of groups) {
      visible.push({date, fragment: createEvent(event, group, date, byUpload)});
    }
  }

  visible.sort((first, second) => second.date.localeCompare(first.date));
  status.textContent = eventCount + ' 個場次／節目 · ' + videoCount + ' 支影片';
  results.replaceChildren();
  if (visible.length) {
    const heading = document.createElement('h2');
    heading.className = 'sr-only';
    heading.textContent = categories[selected];
    results.append(heading, ...visible.map(({fragment}) => fragment));
  } else {
    const message = document.createElement('p');
    message.className = 'empty';
    message.textContent = '找不到符合條件的影片。試試其他關鍵字或選擇「全部」。';
    results.append(message);
  }
}

for (const [key, label] of Object.entries(categories)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.setAttribute('aria-pressed', String(key === selected));
  button.addEventListener('click', () => {
    selected = key;
    for (const filter of filters.children) {
      filter.setAttribute('aria-pressed', String(filter === button));
    }
    render();
  });
  filters.append(button);
}

search.addEventListener('input', render);
order.addEventListener('change', render);
render();
