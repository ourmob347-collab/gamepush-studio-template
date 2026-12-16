"""Offline checks for job boundaries, retry behaviour and simulator input."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
import qwen_flow as flow
import qwen_lab as lab


def answer(value):
    return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps(value)}}]}


class TestQueue(unittest.TestCase):
    def test_isolation(self):
        jobs = flow.jobs(json.loads((ROOT/'tools/qwen_plan.json').read_text()))
        self.assertEqual(len(jobs),24)
        self.assertEqual(sum(j[1]=='ux' for j in jobs),8)
        self.assertNotIn('локальным сохранением',next(j[2] for j in jobs if j[0]=='ux-observer'))

    def test_retry_then_cache(self):
        task=('resume','copy','Меню')
        valid=dict(name='Продолжить',hint='Вернуться к игре',risk='Потеря прогресса')
        with tempfile.TemporaryDirectory() as folder, patch.object(flow,'request') as api:
            api.side_effect=[answer(dict(valid,name='z'*80)),answer(valid)]
            for _ in range(2):
                self.assertEqual(flow.run(task,Path(folder),'mock',False),valid)
            self.assertEqual(api.call_count,2)
            self.assertIn('name должно',api.call_args.args[1]['messages'][1]['content'])
            self.assertEqual(len(api.call_args.args[1]['messages']),2)

    def test_invalid_data(self):
        self.assertTrue(flow.check(dict(name='<b>',hint='OK',risk='OK'),'copy'))
        self.assertTrue(flow.check(dict(name='Шум',hint='OK',risk='OK',code='text'),'copy'))
        self.assertTrue(flow.check({},'ux','ux-observer'))

    def test_policy(self):
        self.assertFalse(lab.validate({'threshold':True}))
        self.assertFalse(lab.validate({'threshold':19}))
        d={'threshold':12}
        self.assertTrue(lab.validate(d))
        self.assertEqual(lab.simulate(d,1,50),lab.simulate(d,1,50))


if __name__=='__main__':
    unittest.main()
