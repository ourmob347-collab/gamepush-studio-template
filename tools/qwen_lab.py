"""Generate constrained player strategies. Only the project's own simulator runs."""
import json
from pathlib import Path

from qwen_probe import request

ROOT = Path(__file__).resolve().parents[1]
# A standalone example outside the game. Replace this adapter with the project's simulator.
ROLES = {'careful':'Осторожная стратегия','steady':'Равномерная стратегия','bold':'Рискованная стратегия'}
RULES = """Задай порог остановки от 2 до 18 для игры с кубиками. Цель — набрать как можно больше
очков в сумме по раундам. Броски от 2 до 6 добавляют очки в раунд, единица обнуляет и завершает раунд.
Когда сумма достигает порога, раунд заканчивается, сумма сохраняется. Верни только JSON."""
FIELDS = {'threshold':{'type':'integer','minimum':2,'maximum':18}}


def validate(d):
    return (isinstance(d,dict) and set(d)=={'threshold'} and type(d['threshold']) is int
            and 2<=d['threshold']<=18)


def simulate(d, start, n):
    import random
    if not validate(d):
        raise ValueError('Invalid policy')
    score = 0
    for seed in range(start,start+n):
        rng=random.Random(seed)
        total=0
        while total<d['threshold']:
            face=rng.randint(1,6)
            if face==1:
                total=0
                break
            total+=face
        score+=total
    return {'runs':n,'score':score}


def propose(model, role, previous=None):
    schema = {'type':'object','properties':FIELDS,'required':list(FIELDS),'additionalProperties':False}
    prompt = RULES + '\n' + ROLES[role]
    if previous:
        prompt += '\nСкорректируй хотя бы один параметр с учётом суммы очков. ' + json.dumps(previous)
    for attempt in range(3):
        response = request('chat/completions', {
            'model':model,'messages':[{'role':'user','content':prompt}],
            'temperature':.4,'max_tokens':500,'chat_template_kwargs':{'enable_thinking':False},
            'response_format':{'type':'json_schema','json_schema':{'name':'strategy','strict':True,'schema':schema}},
        })
        try:
            choice = response['choices'][0]
            d = json.loads(choice['message']['content'])
            if choice['finish_reason']=='stop' and validate(d) and (not previous or d!=previous['policy']):
                return d
        except (TypeError,ValueError,KeyError,IndexError):
            pass
        prompt += '\nИсправь ответ. Поменяй порог. Дай другое целое число от 2 до 18.'
    raise ValueError(role+' failed strategy validation')


def experiment(pool, model, folder):
    def trial(role):
        p = propose(model,role)
        first = {'policy':p, 'train':simulate(p,1,200)}
        revised = propose(model,role,first)
        second = {'policy':revised, 'train':simulate(revised,1,200)}
        best = max([first,second],key=lambda row:row['train']['score'])
        test = simulate(best['policy'],10001,1000)
        print(role, first['train']['score'], second['train']['score'], 'holdout',test['score'],flush=True)
        return role, {'rounds':[first,second],'chosen':best['policy'],'holdout':test}
    results = dict(pool.map(trial,ROLES))
    (folder/'lab.json').write_text(json.dumps({'model':model,'results':results},indent=2),encoding='utf8')
