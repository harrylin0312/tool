const categories = {
  all: '全部',
  stage: '打歌',
  program: '節目',
  camera: '直拍',
  behind: '幕後',
  personal: '個人／小分隊'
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
  if (format === '個人舞台' || format.startsWith('完整現場演唱')) return 'stage';
  return /舞蹈|幕後|花絮|Vlog/.test(format) ? 'behind' : 'program';
}

function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[./-]/g, '').trim();
}

function createEvent(event, videos) {
  const fragment = template.content.cloneNode(true);
  const date = fragment.querySelector('time');
  if (event.date) {
    date.dateTime = event.date;
    date.textContent = event.date.replaceAll('-', '.');
  } else {
    date.replaceWith('日期待核實');
  }
  fragment.querySelector('.event-date span').textContent = event.dateLabel || '';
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

function render() {
  const words = normalize(search.value).split(/\s+/).filter(Boolean);
  const visible = [];
  let videoCount = 0;
  const dated = order.value === 'old' ? [...events].reverse() : events;
  const list = [...dated, ...undatedEvents];

  for (const event of list) {
    const videos = event.videos.filter(([, format, member, duration]) => {
      const category = categoryOf(event, format);
      const matchesCategory = selected === 'all' || category === selected ||
        (selected === 'personal' && event.guests?.length);
      const metadata = normalize([
        event.date, event.date?.slice(2), event.show, event.channel, event.title,
        event.note, format, duration, member, ...(event.guests || []), member && '直拍 fancam', categories[category]
      ].join(' '));
      return matchesCategory && words.every(word => metadata.includes(word));
    });
    if (videos.length) {
      visible.push(createEvent(event, videos));
      videoCount += videos.length;
    }
  }

  status.textContent = visible.length + ' 個場次／節目 · ' + videoCount + ' 支影片';
  results.replaceChildren();
  if (visible.length) {
    const heading = document.createElement('h2');
    heading.className = 'sr-only';
    heading.textContent = categories[selected];
    results.append(heading, ...visible);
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
