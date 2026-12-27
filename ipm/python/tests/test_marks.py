"""aperture_marks: which file each watermark belongs to, over real files in a temporary folder."""

import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'lib'))
import aperture_marks as marks  # noqa: E402

LOG = ''.join('12/27/26-10:00:%02d:000 (1) 0 [X] entry %d\n' % (i % 60, i) for i in range(100))


class MatchTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def file(self, name, text):
        path = os.path.join(self.folder.name, name)
        with open(path, 'w') as handle:
            handle.write(text)
        return {'id': name, 'path': path}

    def mark(self, f, key=None, indexed_to=None):
        size = os.path.getsize(f['path'])
        return {'key': key or f['id'], 'path': f['path'], 'signature': marks.signature(f['path']),
                'indexedTo': size if indexed_to is None else indexed_to, 'bytes': size}

    def test_a_rotated_log_keeps_its_watermark_under_its_new_name(self):
        log = self.file('messages.log', LOG)
        mark = self.mark(log)
        old = {'id': 'messages.old_1', 'path': log['path'][:-3] + 'old_1'}
        os.rename(log['path'], old['path'])
        new = self.file('messages.log', LOG.replace('entry', 'other'))
        live, gone = marks.match([new, old], [mark])
        self.assertEqual(live, {'messages.old_1': mark})
        self.assertEqual(gone, [])

    def test_a_log_that_grew_is_the_same_log(self):
        for text in (LOG[:60], LOG):
            log = self.file('messages.log', text)
            mark = self.mark(log)
            self.file('messages.log', text + LOG)
            self.assertEqual(marks.match([log], [mark]), ({'messages.log': mark}, []))

    def test_a_log_deleted_or_cut_short_leaves_its_rows_without_a_file(self):
        log = self.file('messages.log', LOG)
        mark = self.mark(log)
        self.file('messages.log', LOG[:600])
        self.assertEqual(marks.match([log], [mark]), ({}, ['messages.log']))
        os.remove(log['path'])
        self.assertEqual(marks.match([log], [mark]), ({}, ['messages.log']))

    def test_a_short_beginning_proves_nothing_under_another_name(self):
        empty = self.file('messages.log', '')
        mark = self.mark(empty)
        other = self.file('messages.old_1', LOG)
        os.remove(empty['path'])
        self.assertEqual(marks.match([other], [mark]), ({}, ['messages.log']))

    def test_two_marks_that_fit_one_file_give_it_the_one_further_on(self):
        log = self.file('messages.log', LOG)
        behind, ahead = self.mark(log, 'a', 700), self.mark(log, 'b')
        self.assertEqual(marks.match([log], [behind, ahead]), ({'messages.log': ahead}, ['a']))

    def test_the_index_is_rebuilt_once_a_tenth_of_it_has_no_file(self):
        live = {'messages.log': {'key': 'messages.log#1'}}
        self.assertFalse(marks.rebuild_due({'MESSAGES.LOG#1': 100}, live))
        self.assertFalse(marks.rebuild_due({'MESSAGES.LOG#1': 100, 'GONE': 5}, live))
        self.assertTrue(marks.rebuild_due({'MESSAGES.LOG#1': 100, 'GONE': 12}, live))
        self.assertEqual(marks.hidden({'MESSAGES.LOG#1': 100, 'GONE': 12}, live), 12)


if __name__ == '__main__':
    unittest.main()
