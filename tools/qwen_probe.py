"""Run three independent, bounded checks on an OpenAI-compatible Qwen service."""
import concurrent.futures
import json
import os
import sys
import time
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(route, payload=None):
    url = os.environ['QWEN_BASE_URL'].rstrip('/') + '/' + route
    body = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=body, headers={
        'Authorization': 'Bearer ' + os.environ['QWEN_API_KEY'],
        'Content-Type': 'application/json',
    })
    with urllib.request.build_opener(NoRedirect).open(req, timeout=100) as response:
        return json.load(response)


CASES = {
    'text': ('Переведи на английский «Возьми {n} карт». Верни {"en":"..."}, до 22 символов в переводе. Оставь {n} как есть.',
             lambda r: isinstance(r.get('en'), str) and len(r['en']) <= 22 and
             r['en'].count('{n}') == 1 and 'draw' in r['en'].lower() and 'card' in r['en'].lower()),
    'rules': ('Было 15 здоровья и 4 брони. Удары 3, 5, 2. Каждый удар сперва расходует броню один к одному, остаток снимает здоровье. Броня не восстанавливается. Верни {"hp":[число после каждого удара],"armor":[число после каждого удара]}.',
              lambda r: r == {'hp': [15, 11, 9], 'armor': [1, 0, 0]}),
    'ads': ('Награда выдаётся один раз за уникальный id только при явном rewarded=true. События по порядку: A null, B false, C true, C true, A true, D отсутствует. Верни {"grant":[номера событий для выдачи наград, начиная с 1]}.',
            lambda r: r == {'grant': [3, 5]}),
}


GUIDED = {
    'text': ('Карточная игра. Глоссарий: взять карту = draw, сбросить = discard, броня = armor. Переведи три строки на английский: «Возьми {n} карт», «Сбрось {n} карт», «Получи {n} брони». Не меняй {n}. Формат {"en":[три строки в указанном порядке]}, до 22 символов в каждой без точек.',
             lambda r: r == {'en': ['Draw {n} cards', 'Discard {n} cards', 'Gain {n} armor']}),
    'rules': ('После каждого удара d вычисляй blocked=min(armor,d), hp=hp-(d-blocked), armor=armor-blocked. Начни с hp=15, armor=4. Обработай три удара по порядку [3,5,2]. Верни {"hp":[три числа после ударов],"armor":[три числа после ударов]}. Начальные значения в ответ не включай.',
              CASES['rules'][1]),
    'ads': ('Проверь события по порядку с 1. Выдать один раз за id при явном rewarded=true. Ошибки, отмены и повторная выдача запрещены. События [A false, B true, B true, C null, A true, D error, D true, A true]. Верни {"grant":[номера событий, когда выдали награду]}.',
            lambda r: r == {'grant': [2, 5, 7]}),
}


def probe(name, model):
    text, check = (GUIDED if '--guided' in sys.argv else CASES)[name]
    thinking = '--thinking' in sys.argv
    start = time.monotonic()
    try:
        result = request('chat/completions', {
            'model': model, 'messages': [{'role': 'user', 'content': text + ' Только JSON без Markdown.'}],
            'temperature': 0, 'max_tokens': 1600 if thinking else 512,
            'chat_template_kwargs': {'enable_thinking': thinking},
        })
        choice = result['choices'][0]
        reply = json.loads(choice['message']['content'])
        ok = choice['finish_reason'] == 'stop' and isinstance(reply, dict) and check(reply)
        print(name, 'PASS' if ok else 'FAIL', round(time.monotonic() - start, 2), 's',
              json.dumps(reply, ensure_ascii=True)[:240])
        return ok
    except (urllib.error.URLError, ValueError, KeyError, TypeError, IndexError, TimeoutError) as error:
        print(name, 'ERROR', type(error).__name__, getattr(error, 'code', ''))
        return False


def main():
    for key in ('QWEN_API_KEY', 'QWEN_BASE_URL'):
        if not os.environ.get(key):
            sys.exit('Missing ' + key)
    try:
        models = [m['id'] for m in request('models')['data']]
    except urllib.error.HTTPError as error:
        sys.exit('GET models HTTP ' + str(error.code))
    model = os.environ.get('QWEN_MODEL') or (models[0] if len(models) == 1 else None)
    if not model or model not in models:
        sys.exit('Select QWEN_MODEL from ' + repr(models))
    print('Model:', model, 'guided' if '--guided' in sys.argv else 'baseline')
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        outcomes = list(pool.map(lambda name: probe(name, model), CASES))
    sys.exit(0 if all(outcomes) else 1)


if __name__ == '__main__':
    main()
