"""Export, review and compare Quran Caption's native video projects on Windows."""

import argparse
import base64
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'src-tauri/target/visual/candidates'
MARKERS = [(x, y) for x in (20, 300) for y in (20, 160)]
REF = ROOT / 'tests/fixtures/videos'
FPS = 10
FAMILIES = ['enter', 'exit', 'loop', 'line', 'glow', 'background', 'border', 'outline',
            'shadow', 'neon', 'filters', 'word', 'echo', 'arabic-3d']
# Fit, keep, horizontal offset, explicit break. The text box is narrower than the pair.
VERSE = [(fit, keep, x, False) for fit in (False, True) for keep in (False, True)
         for x in (0, -277, 277)] + [(True, True, 0, True)]


def subtitle(start=0, english=False, groups=None, **styles):
    """Build a timed caption with a shared translation group and a real Arabic stretch."""
    words = groups or (['All praise', 'is for Allah,', 'the Lord', 'of all worlds'] if english else [
        'الْحَمْدُ', 'لِلَّهِ', 'رَبِّ', 'الْعَالَمِينَ'])
    runs = []
    for i, group in enumerate(words):
        for word in group.split():
            if runs:
                runs.append(dict(text=' '))
            runs.append(dict(text=word, words=[i], font='Zain' if english else 'Hafs'))
    if not english:
        runs[-1]['madds'] = [[7, start + 700, start + 970]]
    return dict(id='en' if english else 'arabic', subtitle=True, ranges=[[start, start + 1000]],
                ayah=[start, start + 1000], runs=runs,
                times=[[start + a, start + b] for a, b in [(0, 200), (200, 400), (400, 700), (700, 1000)]],
                styles={'font-size': 50, 'width': 85, 'text-color': '#f5f2d9', **styles})


def scene(start, *rows, duration=1000, size=(640, 360), output=(320, 180), **extra):
    """Describe one shot using native preview coordinates and export pixels."""
    return dict(start=start, end=start + duration, fps=FPS, size=size, output=output,
                rows=[dict(id='global'), *rows], **extra)


# Camera layout, language, simultaneous word effects in paint order.
STACKS = {
    'spiral': (2, False, [3, 2, 11, 4]),
    'shared': (2, True, [11, 2, 3, 7]),
    'tunnel': (1, False, [14, 11, 5, 2]),
    'orbit': (0, True, [15, 11, 0, 4]),
    'madd': (12, False, [20, 2, 11, 8]),
    'carousel': (10, True, [18, 11, 7, 5]),
    'depth': (19, False, [16, 11, 4, 9]),
    'wave': (21, True, [17, 11, 1, 2]),
    'fly': (17, False, [19, 11, 3, 5]),
    'infinity': (15, True, [8, 11, 2, 4]),
}


def stacked(c, layout, english, variants):
    """Combine word-specific paint, timed reveals and 3D, including linked verse numbers."""
    looks = {
        0: dict(color='#ffe12b'), 1: dict(color='#ffce62', keep=True),
        2: dict(color='#43e7ff', thickness=5, offset=30, applyToVerseNumber=True),
        3: dict(color='#9b4ac8', opacity=76, paddingX=9, radius=14, applyToVerseNumber=True),
        4: dict(lift=12), 5: dict(size=125), 7: dict(color='#ffa654', glowRadius=16),
        8: dict(color='#344b90', opacity=85), 9: dict(color='#44ebbd', thickness=5),
        11: dict(keep=False),
    }
    effects = [dict(c['animations'][11][v], fadeIn=310 if v == 11 else 90, fadeOut=80,
                    appearance=looks.get(v, {}))
               for v in variants]
    camera = dict(variant=layout, camera=dict(rhythm=2, travel=280, groupHighlight=int(english)))
    row = subtitle(0, english, **{
        'font-size': 46 if english else 56, 'wbw-enable': True, 'wbw-color': '#fed869',
        'animation-11': json.dumps(dict(effects[0], additional=effects[1:])),
        'animation-13': json.dumps(camera), 'verse-number-keep-with-word': True,
        'verse-number-color': '#e5c779', 'shadow-enable': True,
        'text-shadow': 5, 'text-shadow-color': '#684cdb'})
    row.update(ranges=[[0, 2400]], ayah=[0, 2400],
               times=[[0, 500], [500, 1050], [1050, 1600], [1600, 2400]])
    words = [r for r in row['runs'] if r.get('words')]
    words[0].update(color='#fc9781', bold=True)
    words[1].update(appearance=dict(outlineWidth=2, outlineColor='#ee706e', size=115))
    words[-2].update(color='#6affc9', appearance=dict(backgroundColor='#315f6a', paddingX=6,
                                                      paddingY=4, radius=8, backgroundOpacity=95))
    words[-1].update(underline=True, appearance=dict(underlineColor='#ff9165', thickness=4))
    if not english:
        words[-1]['madds'] = [[7, 1600, 2250]]
        row['runs'].append(dict(text=' ٢', font='Hafs', words=[3], verse=True))
    return row


def animation_style(family, variant):
    """Enable the matching style layer in both preset and keyed shots."""
    return {f'animation-{family}': json.dumps(variant),
            'line-background-enable': family == 3, 'line-background-color': '#337799',
            'line-background-height': 64, 'text-glow-enable': family == 4,
            'text-glow-color': '#ffeaba', 'text-glow-blur': 8,
            'background-enable': family == 5, 'background-color': '#347878',
            'border-enable': family == 6, 'border-width': 4, 'border-color': '#ffc090',
            'outline-enable': family == 7, 'text-outline': 2, 'text-outline-color': '#bb7744',
            'shadow-enable': family == 8, 'text-shadow': 7, 'text-shadow-color': '#aabbcc',
            'text-neon-enable': family == 9, 'text-neon-color': '#23ffdd',
            'text-intensity': 6, 'effects-enable': family == 10,
            'wbw-enable': family == 11, 'wbw-color': '#44ffff'}


def pulse(low, high, start=0, easing='easeInOut'):
    """Hold the endpoints and reverse midway through a one-second shot."""
    return [dict(time=start + 100, value=low, easing=easing),
            dict(time=start + 500, value=high), dict(time=start + 800, value=low)]


def projects(c):
    """Yield named export inputs. Each additional catalogue variant gets a whole shot."""
    shots = []
    for i, (fit, keep, x, newline) in enumerate(VERSE):
        start = i * 300
        row = subtitle(start, **{'font-size': 60, 'line-height': 1.2, 'width': 9,
                                'fit-text-to-box': fit, 'horizontal-position': x,
                                'verse-number-keep-with-word': keep, 'text-color': '#ffffff'})
        row.pop('times')
        row['ranges'] = [[start, start + 300]]
        row['runs'] = [dict(font='Hafs', text='ا'), dict(font='Hafs', text='\n١' if newline else ' ١',
                                                       verse=True, color='#ff3333')]
        shots.append(scene(start, row, duration=300, size=(608, 1080), output=(1080, 1920)))
    yield 'verse-portrait', shots, {}

    # Al-Fatiha 6 and 7. The medallion has the same height in both verses.
    shots = []
    for fit in (False, True):
        for number, text in [('٦', 'ٱهْدِنَا ٱلصِّرَاطَ ٱلْمُسْتَقِيمَ'),
                             ('٧', 'صِرَاطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ وَلَا ٱلضَّالِّينَ')]:
            t = len(shots) * 2000
            words = text.split()
            row = subtitle(t, groups=words, **{
                'font-size': 200, 'line-height': 1.6, 'width': 100, 'max-height': 311,
                'fit-text-to-box': fit, 'verse-number-keep-with-word': True,
                'animation-13': '{"variant":2,"camera":{"rhythm":2,"drift":0,"neighbors":0}}'})
            row['runs'][-1].pop('madds')
            row['runs'].append(dict(font='Hafs', text=' ' + number, words=[len(words) - 1],
                                    verse=True, color='#ff3333'))
            marks = [t + i * 1600 // (len(words) - 1) for i in range(len(words))] + [t + 2000]
            row.update(ranges=[[t, t + 2000]], ayah=[t, t + 2000], times=list(zip(marks, marks[1:])))
            shots.append(scene(t, row, duration=2000, size=(1920, 1080), output=(640, 360)))
    yield 'verse-3d', shots, {}

    for position in ('before', 'after'):
        shots = []
        for example in c['numbers']:
            if example['position'] != position:
                continue
            t = len(shots) * 3400
            rtl = example['mode'] == 'rtl'
            ar = subtitle(t, **{'vertical-position': -75, 'wbw-enable': True,
                                'animation-11': '{"variant":0,"sync":"word","appearance":{"color":"#55ffff"}}'})
            ar.update(ranges=[[t, t + 3400]], ayah=[t, t + 3400],
                      times=[[t + a, t + b] for a, b in c['numbers'][0]['times']])
            tr = subtitle(t, True, **{'vertical-position': 62, 'verse-number-color': '#ff3030',
                                      'text-direction': rtl, 'fit-text-to-box': True, 'width': 70,
                                      'animation-13': '{"variant":2,"camera":{"rhythm":2,"travel":160}}'})
            tr.update(ranges=ar['ranges'], ayah=ar['ayah'], links=example.get('links', []),
                      runs=[dict(run, font='Hafs' if rtl else 'Zain') for run in example['runs']],
                      times=[[t + a, t + b] for a, b in example.get('times', [])])
            shots.append(scene(t, ar, tr, duration=3400, output=(640, 360)))
        yield 'numbers-' + position, shots, {}

    shots = []
    for example in c['numbers']:
        if example['mode'] != 'reordered':
            continue
        t = len(shots) * 3400
        row = subtitle(t, True, **{'verse-number-color': '#ff3030', 'wbw-enable': True,
                                  'animation-11': '{"variant":13,"sync":"word","fadeIn":0,"fadeOut":0}'})
        row.update(ranges=[[t, t + 3400]], ayah=[t, t + 3400],
                   runs=[dict(run, font='Zain') for run in example['runs']],
                   times=[[t + a, t + b] for a, b in example['times']])
        shots.append(scene(t, row, duration=3400, output=(640, 360)))
    yield 'numbers-current', shots, {}

    shots = []
    for rtl in (False, True):
        for prefix in (True, False):
            for x in (-200, 0, 200):
                t = len(shots) * 300
                font = 'Hafs' if rtl else 'Zain'
                row = subtitle(t, True, **{'font-size': 88, 'text-direction': rtl, 'width': 32,
                                           'horizontal-position': x, 'fit-text-to-box': True,
                                           'text-color': '#ffffff', 'verse-number-color': '#ff3030'})
                row.pop('times')
                marker = '١٢٣' if rtl else '123'
                row['runs'] = [dict(text='العالمين' if rtl else 'worlds', font=font)]
                row['runs'].insert(0 if prefix else 1, dict(font=font, verse=True,
                                   text=marker + ' ' if prefix else ' ' + marker))
                for lines in (0, 1):
                    sample = deepcopy(row)
                    start = len(shots) * 300
                    sample.update(ranges=[[start, start + 300]], ayah=[start, start + 300])
                    sample['styles']['max-line'] = lines
                    shots.append(scene(start, sample, duration=300, size=(608, 1080), output=(608, 1080)))
    yield 'numbers-fit', shots, {}

    # Sample successive positions at the same reading phase, with no preview-only drag flag.
    for enabled in (False, True):
        shots = []
        for i, y in enumerate(range(-80, 101, 10)):
            t = i * 100
            ar = subtitle(t, **{'vertical-position': y, 'font-size': 50, 'text-color': '#54ffff',
                                'animation-13': '{"variant":0,"camera":{"rhythm":2,"drift":0}}'})
            ar.update(ranges=[[t - 600, t + 1000]], ayah=[t - 600, t + 1000],
                      times=[[t - 600, t - 400], [t - 400, t + 400], [t + 400, t + 700], [t + 700, t + 1000]])
            tr = subtitle(t, True, **{'vertical-position': 28, 'width': 58, 'font-size': 32,
                                      'text-color': '#ff5858'})
            shot = scene(t, tr, ar, duration=100, output=(640, 360))
            shot['rows'][0]['styles'] = {'anti-collision': enabled, 'spacing': 10}
            shots.append(shot)
        yield 'orbit-resolved' if enabled else 'orbit-free', shots, {}

    for name, config in STACKS.items():
        row = stacked(c, *config)
        yield 'stack-' + name, [scene(0, row, duration=2400, output=(640, 360))], {}

    for family, variants in enumerate(c['animations']):
        for english in ([False, True] if family in (11, 13) else [False]):
            shots = []
            for i, variant in enumerate(variants):
                t = i * 1000
                style = animation_style(family, variant)
                if family == 13:
                    style['animation-13'] = json.dumps(dict(variant=i, camera=dict(rhythm=2)))
                row = subtitle(t, english, **style)
                if family in (5, 6):
                    row['background'] = []
                    row['styles']['max-height'] = 105
                if family == 11 and i == 11:
                    for run in row['runs']:
                        if run.get('words'):
                            run.update(color='#69ffe7', underline=True)
                echoes = [dict(layer, runs=row['runs'], ranges=row['ranges'])
                          for layer in c['echoes'][i]] if family == 12 else []
                shots.append(scene(t, *echoes, row))
            name = ('translation-3d' if family == 13 else 'translation-word') if english else FAMILIES[family]
            yield name, shots, {}

    # Bilingual entrance and exit, including a saved stagger from the previous inspector.
    shots = []
    for sync in ('fixed', 'clip', 'ayah', 'word'):
        for unit in ('word', 'line', 'block'):
            for reverse in (False, True):
                for edge in (0, 1):
                    t = len(shots) * 1000
                    ink = dict(variant=31, unit=unit, sync=sync, reverse=reverse, stagger=.11)
                    if sync == 'fixed':
                        ink.update(duration=800, delay=100)
                    styles = {f'animation-{edge}': json.dumps(ink), 'font-size': 42, 'width': 48}
                    ar = subtitle(t, **styles, **{'vertical-position': -80, 'verse-number-color': '#ffcc66'})
                    ar['runs'].append(dict(text=' ٢', font='Hafs', words=[3], verse=True))
                    en = subtitle(t, True, **styles, **{'vertical-position': 80})
                    shots.append(scene(t, ar, en))
    # Both edges on the same caption, with the original 1,874 ms duration and a long second line.
    t = len(shots) * 1000
    ink = json.dumps(dict(variant=31, duration=1874, stagger=.11))
    ar = subtitle(t, groups=['فَأَنْبَتْنَا', 'بِهِ', 'جَنَّاتٍ', 'وَحَبَّ', 'الْحَصِيدِ'], **{
        'animation-0': ink, 'animation-1': ink, 'width': 53, 'font-size': 58,
        'verse-number-color': '#ffcc66', 'verse-number-keep-with-word': True})
    ar['runs'][-1].pop('madds')
    ar['runs'].append(dict(text=' ٩', font='Hafs', words=[4], verse=True))
    ar.update(ranges=[[t, t + 4000]], ayah=[t, t + 4000], times=[])
    shots.append(scene(t, ar, duration=4000))
    yield 'progressive-ink', shots, {}

    # Compare every entrance and exit on the same two lines and verse marker.
    shots = []
    for variant in range(len(c['animations'][0])):
        t = variant * 4000
        styles = dict(ar['styles'])
        for edge in (0, 1):
            styles[f'animation-{edge}'] = json.dumps(dict(c['animations'][edge][variant], duration=1874))
        row = dict(ar, styles=styles, ranges=[[t, t + 4000]], ayah=[t, t + 4000])
        shots.append(scene(t, row, duration=4000))
    yield 'qaf-edges', shots, {}

    # Keep Z independent of lens changes so a flat zoom cannot mask lost depth.
    free = next(m for m in c['camera'] if m['kind'] == 'freeCamera')
    travel = dict(free, target='background', start=0, end=3000,
                  z=[dict(time=300, value=0), dict(time=1200, value=25),
                     dict(time=2100, value=25), dict(time=2900, value=0)],
                  yaw=[dict(time=1200, value=0), dict(time=2100, value=4), dict(time=2900, value=0)],
                  fov=[dict(time=1200, value=64), dict(time=2100, value=58), dict(time=2900, value=64)])
    for e in c['environments']:
        name = f"environment-{e['kind']:02}"
        if e['kind'] not in (2, 22, 38):  # Golden Hall, Enchanted Forest, Sunset Clouds
            continue
        row = subtitle()
        row['ranges'] = [[0, 3000]]
        row['ayah'] = [0, 3000]
        yield name, [scene(0, row, duration=3000, environment=dict(e, ambient=0),
                           camera_motion=[travel])], {}

    motions = [dict(m, start=i * 1000, end=i * 1000 + 1000) for i, m in enumerate(c['camera'])]
    motions[0]['z'] = [dict(time=0, value=-200), dict(time=900, value=200)]
    shots = [scene(i * 1000, subtitle(i * 1000)) for i in range(len(motions))]
    shots[0]['camera_motion'] = motions
    yield 'camera', shots, {}

    backdrop = dict(id='overlay-svg', z=-3, styles={
        'bitmap': '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">'
                  '<rect width="640" height="360" fill="#192d4a"/>'
                  '<circle cx="460" cy="180" r="118" fill="#ad6132"/></svg>', 'stretch': True})
    effects = [dict(e, start=i * 1000, end=i * 1000 + 1000, preview=False)
               for i, e in enumerate(c['screen'])]
    yield 'screen', [scene(i * 1000, backdrop, subtitle(i * 1000)) for i in range(len(effects))], dict(screen=effects)
    # Animation curves follow project time, even across a cut or a change of language.
    captions = []
    for family, variant in enumerate([3, 3, 10, 8, 8, 8, 8, 8, 8, 8, 8, 3, 0, 2]):
        t = family * 1000
        animation = dict(c['animations'][family][variant])
        tracks = dict(intensity=pulse(.15, 1.4, t), stagger=pulse(0, .8, t))
        if 3 <= family <= 10:
            tracks.update(opacity=pulse(10, 100, t), reach=pulse(3, 40, t), weight=pulse(1, 5, t))
        if family == 13:
            animation['camera'] = dict(rhythm=2)
            tracks = dict(strength=pulse(20, 120, t), angle=pulse(15, 60, t),
                          tilt=pulse(-15, 20, t), size=pulse(75, 120, t), light=pulse(65, 150, t))
        animation['parameters'] = tracks
        row = subtitle(t, family % 2 == 1, **animation_style(family, animation))
        if family in (5, 6):
            row['background'] = []
            row['styles']['max-height'] = 105
        echoes = [dict(layer, runs=row['runs'], ranges=row['ranges'])
                  for layer in c['keyedEchoes']] if family == 12 else []
        captions.append(scene(t, *echoes, row))
    yield 'keyframes-text', captions, {}

    # Each overlay restarts its own clock. Exercise both continuously moving and bounded cameras.
    keyed = []
    moves = []
    for i, effect in enumerate(effects):
        mode = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'instant'][i % 5]
        keyed.append(dict(effect, intensity=pulse(.25, .95), opacity=pulse(.5, 1),
                          speed=pulse(.25, 2, easing=mode), protection=pulse(0, .8),
                          margin=pulse(5, 65), knobs=[pulse(.25, .8, easing=mode) for _ in effect['knobs']]))
        move = motions[i % len(motions)]
        moves.append(dict(move, start=effect['start'], end=effect['end'], intensity=pulse(25, 80),
                          speed=pulse(30, 180, easing=mode), pivot_x=pulse(30, 70), damping=pulse(10, 90),
                          rotation=pulse(0, 8), x=pulse(0, 20), y=pulse(0, 12)))
    shots = [scene(e['start'], backdrop, subtitle(e['start'])) for e in effects]
    shots[0]['camera_motion'] = moves
    yield 'keyframes-video', shots, dict(screen=keyed)

    env = dict(c['environments'][1], ambient=2, start=0, end=3000, parameters=dict(
        ambientStrength=pulse(20, 90), ambientSpeed=pulse(10, 95), light=pulse(50, 180, 1000),
        fog=pulse(10, 85, 1000), dust=pulse(0, 100, 2000), reflection=pulse(0, 100, 2000)))
    yield 'keyframes-scene', [scene(0, subtitle(), duration=3000, environment=env)], {}

    yield 'alpha', [scene(0, subtitle(**{'animation-0': '{"variant":0,"duration":600}'}))], {}
    yield 'square', [scene(0, backdrop, subtitle(**{'width': 60}), size=(640, 640), output=(480, 480))], {}
    yield 'speech', [dict(s, output=[480, 270]) for s in c['speech'] if s['start'] < 2000], {}
    yield 'speech-bracket-cases', [dict(s, output=[640, 360]) for s in c['edgeCases']], dict(ranges=c['ranges'])
    yield 'speech-brackets', [dict(s, output=[960, 540]) for s in c['brackets'] if s['start'] < 12000], {}

    shots = []
    for i, rows in enumerate(c['presets']):
        t = i * 1000
        for r in rows:
            if r.get('subtitle'):
                r['ranges'] = [[t, t + 1000]]
                r['ayah'] = [t, t + 1000]
                r['times'] = subtitle(t)['times']
            if 'font-family' in r['styles'] and r['styles']['font-family'] not in ('Surahs', 'Hafs'):
                r['styles']['font-family'] = 'Zain'
        shots.append(scene(t, *rows[1:], size=(1920, 1080), output=(480, 270)))
    yield 'compositions', shots, {}

    shots = []
    for mode, text in [('auto', 'محمد عبد الحليم'), ('auto', '123 … محمد عبد الحليم'),
                       ('ltr', 'Chapter 12 — سورة يوسف'), ('rtl', 'Chapter 12 — سورة يوسف')]:
        styles = {'font-family': 'Zain', 'font-size': 48, 'text-color': '#ffffff',
                  'custom-text-direction': mode,
                  'horizontal-text-alignment': 'center'}
        row = dict(id='custom:1', runs=[dict(text=text)], styles=styles)
        shots.append(scene(len(shots) * 1000, row, output=(640, 360)))
    yield 'custom-direction', shots, {}

    shots = []
    for t, english in [(0, False), (2000, True)]:
        row = subtitle(t, english, ['Lord', 'of', 'all', 'worlds'] if english else None,
                       **{'font-size': 54, 'width': 96, **c['reading']})
        row.update(ranges=[[t, t + 2000]], ayah=[t, t + 2000],
                   times=[[t + i * 500, t + (i + 1) * 500] for i in range(4)])
        shots.append(scene(t, row, duration=2000, size=(420, 252), output=(420, 252)))
    yield 'cumulative-reading', shots, {}

    shots = []
    for i, font in enumerate(('Hafs', 'IndoPak', 'Scheherazade New', 'Zain')):
        t = i * 1000
        row = subtitle(t, **{'vertical-position': -54})
        row['runs'] = [dict(text='الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ', font=font),
                       dict(text=' ٢', font='Hafs', verse=True)]
        translation = subtitle(t, True, **{'vertical-position': 60})
        translation['runs'] = [dict(text='Peace ﷺ', font='Zain', bold=True),
                               dict(text='  سلام', font='Hafs', color='#ffaa64')]
        shots.append(scene(t, row, translation))
    yield 'fonts', shots, {}

    shots = []
    for i, rhythm in enumerate([0, 1, 2, 2]):
        t = i * 1000
        groups = ['not those', 'You are displeased with,', 'or', 'those who are astray.']
        row = subtitle(t, True, groups, **{
            'animation-13': json.dumps(dict(variant=2, camera=dict(rhythm=rhythm))),
            'animation-11': json.dumps(dict(variant=[2, 2, 2, 13][i], sync='word')),
            'wbw-enable': True})
        if not i:
            row.pop('times')
        shots.append(scene(t, row))
    yield 'spiral-groups', shots, {}

    # A synthetic test signal keeps these exports independent of user media and codecs.
    source = str(OUT / 'signal.wav')
    audio = dict(id=1, path=source, start=0, end=3, offset=0, image=False, repeat=False,
                 appearance=dict(volume=100, balance=-50, fadeIn=300, fadeOut=300))
    wave = dict(id='audio-visualizer', z=1, styles={'audio-visualizer-enable': True,
                'audio-visualizer-mirror': True, 'audio-visualizer-color': '#94ccff',
                'audio-visualizer-end-color': '#e1faff', 'audio-visualizer-floor': 0})
    peaks = base64.b64encode(bytes((i * 13) % 200 for i in range(300))).decode()
    yield 'audio-ranges', [scene(0, wave, duration=3000)], dict(
        audios=[audio], visualizer=dict(clips=[audio], peaks={source: peaks}),
        ranges=[dict(start=0, end=1000), dict(start=2000, end=3000)])

    transitions = [dict(outgoingId=i, incomingId=i + 1, startMs=i * 1000 + 500,
                        endMs=i * 1000 + 1500, effect=effect, curve=[0, 1])
                   for i, effect in enumerate(c['transitions'])]
    base = dict(x=0, y=0, zoomX=100, zoomY=100, rotation=0, opacity=100, anchorX=50, anchorY=50,
                fill=False, left=0, top=0, right=0, bottom=0, flipX=False, flipY=False,
                zoom=1, chroma=False, color=[0, 1, 0], tolerance=28, softness=12, spill=60)
    clips = [dict(id=i, path=str(OUT / f'chart{i % 2}.mp4'), start=i, end=i + 1,
                  offset=0.5, image=False, repeat=False, appearance=dict(volume=0, balance=0, settings=base))
             for i in range(len(transitions) + 1)]
    yield 'transitions', [scene(0, duration=len(clips) * 1000)], dict(videos=clips, transitions=transitions)
    background = dict(clips[0], end=4)
    shots = [scene(i, subtitle(i), **c['background']) for i in range(0, 4000, 1000)]
    yield 'video', shots, dict(videos=[background])
    pan = dict(free, end=4000, z=0, target='background',
               x=[dict(time=0, value=0), dict(time=3900, value=35)])
    yield 'video-pan', [scene(0, subtitle(), duration=4000, camera_motion=[pan])], dict(videos=[background])
    photo = dict(background, image=True, offset=0, path=str(OUT / 'chart.png'))
    yield 'image', shots, dict(videos=[photo])
    # Exercise decoder teardown and reuse, including a seek back into the same file.
    yield 'media-gaps', shots, dict(videos=[dict(background, end=.8), dict(photo, id=1, start=1, end=2),
                                          dict(clips[1], id=2, start=2, end=3),
                                          dict(background, id=3, start=3.2, offset=0)])
    static = next(e for e in c['environments'] if not e['kind'])
    yield 'environment-00', [scene(0, subtitle(), duration=4000, environment=static)], dict(videos=[photo])
    keys = [dict(time=0, value=-70), dict(time=1000, value=70)]
    settings = dict(base, x=keys, zoomX=60, zoomY=60, rotation=keys, opacity=85, flipX=True, z=2)
    top = dict(clips[1], start=0, end=1, track=1, appearance=dict(volume=0, balance=0, settings=settings))
    yield 'layers', [scene(0, subtitle())], dict(videos=[clips[0], top])

    # Same voice clock across both languages while the media changes mid-word.
    for pair, first, second in [('duet', 'spiral', 'carousel'), ('duet-cut', 'madd', 'shared')]:
        ar, en = stacked(c, *STACKS[first]), stacked(c, *STACKS[second])
        for row, y in ((ar, -75), (en, 72)):
            row['styles'].update({'vertical-position': y, 'font-size': 48 if y < 0 else 34,
                                  'outline-enable': True, 'text-outline': 2,
                                  'text-outline-color': '#142038'})
        shot = scene(0, ar, en, duration=2400, output=(640, 360))
        if pair == 'duet-cut':
            media = dict(videos=[clips[0], dict(clips[1], end=2.4)], transitions=transitions[:1],
                         screen=[dict(effects[0], end=2400, opacity=.55)])
        else:
            media = dict(videos=[background, dict(top, end=2.4)])
        yield pair, [shot], media

    scroll = dict(id='surah-name:arabic', z=2, runs=[dict(text='001', font='Surahs')],
                  styles={'vertical-position': -95, 'font-size': 88, 'text-color': '#ffeaaa'})
    yield 'overlays', [scene(0, backdrop, scroll, subtitle(), subtitle(0, True, **{'vertical-position': 83}),
                             environment=c['environments'][1] | {'mode': 1, 'opacity': 0.4})], dict(screen=effects[:1])


def sources(names):
    """Create the tiny synthetic audio and asymmetric test charts needed by media projects."""
    if 'audio-ranges' in names:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i',
                        'aevalsrc=0.1*sin(2*PI*(220+100*t)*t):s=48000:d=3', str(OUT / 'signal.wav')], check=True)
    videos = {'transitions', 'layers', 'video', 'video-pan', 'duet', 'duet-cut', 'media-gaps'}
    if (videos | {'image', 'environment-00'}) & names.keys():
        for i, color in enumerate(('#3466a0', '#cd6932')):
            chart = Image.new('RGB', (320, 180), color)
            for x, y in MARKERS:
                ImageDraw.Draw(chart).rectangle((x - 6, y - 6, x + 5, y + 5), fill='white')
            if i == 0:
                chart.save(OUT / 'chart.png')
            if not videos & names.keys():
                break
            data = bytearray()
            for n in range(50):
                frame = chart.copy()
                step = abs((n % 40) - 20)
                x = 56 + 10 * (20 - step if not i else step)
                ImageDraw.Draw(frame).rectangle((x, 40, x + 19, 55), fill='#ffe998')
                data.extend(frame.tobytes())
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                            '-s', '320x180', '-r', str(FPS), '-i', '-', '-c:v', 'libx264',
                            '-threads:v', '6', '-pix_fmt', 'yuv420p', '-crf', '12', str(OUT / f'chart{i}.mp4')],
                           input=data, check=True)


def controls(row):
    """Remove one component at a time without changing the layout clock or camera path."""
    stack = json.loads(row['styles']['animation-11'])
    extra = stack.pop('additional')
    effects = [stack, *extra]
    alternatives = {}
    for label in ['camera', 'local styles', *(f"word-{fx['variant']}" for fx in effects)]:
        layer = deepcopy(row)
        if label == 'camera':
            del layer['styles']['animation-13']
        elif label == 'local styles':
            for run in layer['runs']:
                for key in ('color', 'bold', 'underline', 'appearance'):
                    run.pop(key, None)
        else:
            first, *rest = [fx for fx in effects if f"word-{fx['variant']}" != label]
            layer['styles']['animation-11'] = json.dumps(dict(first, additional=rest))
        alternatives[label] = [scene(0, layer, duration=2400, output=(640, 360))]
    return alternatives


def frame_count(project):
    """Count exported frames across all selected ranges, including cuts."""
    return round(sum(r['end'] - r['start'] for r in project['output']['ranges']) * FPS / 1000)


def export(names, render, shard=None):
    """Regenerate the production catalogue and render only the selected inputs."""
    OUT.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, QC_RENDER_CATALOG=str(OUT / 'catalog.json'),
               QC_RENDER_PROJECTS=str(OUT / 'projects.json'))
    subprocess.run(['npm.cmd', 'run', 'test:unit', '--', '--run',
                    'tests/server/lib/render/VisualProjects.spec.ts'], check=True, env=env)
    catalogue = json.loads((OUT / 'catalog.json').read_bytes())
    inputs = {}
    for name, shots, media in projects(catalogue):
        if names and name not in names:
            continue
        end = shots[-1]['end']
        ranges = media.pop('ranges', [dict(start=0, end=end)])
        alpha = name == 'alpha'
        path = OUT / (name + ('.mov' if alpha else '.mp4'))
        inputs[name] = dict(captions=shots,
                            media=dict({'duration': end / 1000, 'fps': FPS, 'videos': [], 'audios': []}, **media),
                            output=dict(path=str(path), fps=FPS, ranges=ranges, codec='h264', encoder='software',
                                        renderer='cpu', profile='balanced', preset='veryfast', crf=15,
                                        alpha=alpha, overwrite=True))
    unknown = set(names) - inputs.keys()
    if unknown:
        sys.exit(f'Unknown projects: {sorted(unknown)}')
    if shard:
        index, total = shard
        if not 1 <= index <= total <= len(inputs):
            sys.exit('--shard requires 1 <= index <= total <= number of projects')
        # Place the longest exports first, using the catalogue so missing references still fail.
        loads = [0] * total
        sizes = [(frame_count(project), name) for name, project in inputs.items()]
        for count, name in sorted(sizes, reverse=True):
            slot = loads.index(min(loads))
            loads[slot] += count
            if slot + 1 != index:
                del inputs[name]
    if not render:
        return inputs
    sources(inputs)
    for name, project in inputs.items():
        Path(project['output']['path']).unlink(missing_ok=True)
        if name.startswith('stack-'):
            project['controls'] = controls(project['captions'][0]['rows'][1])
    Path(env['QC_RENDER_PROJECTS']).write_text(json.dumps(list(inputs.values())), encoding='utf8')
    subprocess.run(['cargo', 'test', '--manifest-path', 'src-tauri/Cargo.toml', '--locked', '--lib',
                    'render::export::visual_regression', '--', '--ignored', '--exact',
                    '--nocapture'], check=True, env=env)
    return inputs


def verse_check(frame, index):
    """Check actual glyphs, wrapping, shrink and clipping independently of the baseline."""
    fit, keep, x, newline = VERSE[index // 3]
    red, green = frame[:, :, 0], frame[:, :, 1]
    ny, nx = np.nonzero((red > 130) & (green < 115))
    ty, tx = np.nonzero(green > 160)
    if not len(nx) or not len(tx) or min(nx.min(), tx.min()) == 0 or max(nx.max(), tx.max()) >= 1079:
        raise ValueError(f'frame {index}: missing glyph or clipped at video edge')
    same = keep and (fit or x == 0) and not newline
    shrink = same and fit
    if (ny.min() <= ty.max()) != same or (same and nx.max() >= tx.min()):
        raise ValueError(f'frame {index}: wrong line for fit={fit}, keep={keep}, x={x}, break={newline}')
    width = nx.max() - nx.min() + 1
    height = ty.max() - ty.min() + 1
    if abs(width - (54 if shrink else 77)) > 3 or abs(height - (48 if shrink else 67)) > 3:
        raise ValueError(f'frame {index}: unexpected numeral width {width} or text height {height}')
    box_center = 540 + x * 1080 / 608
    if abs((nx.min() + tx.max()) / 2 - box_center) > (6 if same else 21):
        raise ValueError(f'frame {index}: misplaced text')
    if same and (tx.max() - nx.min() + 1 <= 1080 * .09) != fit:
        raise ValueError(f'frame {index}: incorrect text box overflow')


def check_translation(frame, i, name, shot):
    """Check the visible number against the audio order, direction and fitted text box."""
    r, g, _ = frame.astype(np.int16).transpose(2, 0, 1)
    y, x = np.nonzero(r - g > 100)
    row = shot['rows'][-1]
    rtl = row['styles'].get('text-direction', False)
    prefix = row['runs'][0].get('verse', False)
    if name == 'numbers-fit':
        ty, tx = np.nonzero(g > 140)
        center = 304 + row['styles']['horizontal-position']
        if not len(x) or not len(tx) or np.abs(np.concatenate((x, tx)) - center).max() > 99:
            raise ValueError(f'frame {i}: missing number or overflow outside the translation box')
        if not row['styles']['max-line']:
            if not (y.max() < ty.min() if prefix else y.min() > ty.max()):
                raise ValueError(f'frame {i}: incorrect translation line break')
            return
        if abs(ty.mean() - y.mean()) > 10:
            raise ValueError(f'frame {i}: translation did not shrink to one line')
    else:
        phase = i % 34
        if phase not in (4, 11, 19, 28):
            return
        # The first two intervals share a plane for linked words. The partial mapping
        # starts at the second audio word. Untimed captions stay on a single plane.
        extended = bool(row.get('links')) or len(row['times']) == 3
        first = phase == 4 or (phase == 11 and extended)
        visible = not row['times'] or (first if prefix else phase == 28)
        if bool(visible) != (len(x) > 100):
            raise ValueError(f'frame {i}: translation number out of sync')
        if not visible:
            return
        _, tx = np.nonzero(frame[170:].min(axis=2) > 145)
    if not len(tx) or not (x.max() < tx.min() if prefix != rtl else x.min() > tx.max()):
        raise ValueError(f'frame {i}: number on the wrong side of the translation')


def check_orbit(frame, i, resolved):
    """Track the foreground, a neighboring plane and the two-line translation separately."""
    r, g, _ = frame.astype(np.int16).transpose(2, 0, 1)
    active = np.nonzero(g - r > 90)[0]
    neighbor = np.nonzero((g - r)[:, :231] > 15)[0]
    text = np.nonzero(r - g > 90)[0]
    if not len(active) or not len(neighbor) or not len(text):
        raise ValueError(f'frame {i}: missing Orbit layer')
    if resolved:
        if active.max() >= text.min() and active.min() <= text.max():
            raise ValueError(f'frame {i}: collision remains after release')
    elif (abs(active.mean() - 108 - 10 * i) > 2 or abs(neighbor.mean() - 104 - 10 * i) > 5
          or abs(text.min() - 178) > 2):
        raise ValueError(f'frame {i}: Orbit blocked or translation displaced')


def check_background(frame, i, video):
    """Distinguish unwanted camera motion from the moving object inside the source."""
    for x, y in MARKERS:
        patch = frame[y - 15:y + 15, x - 15:x + 15]
        dy, dx = np.nonzero(patch.min(axis=2) > 220)
        if not 125 <= len(dx) <= 165 or max(abs(dx.mean() - 14.5), abs(dy.mean() - 14.5)) > .6:
            raise ValueError(f'frame {i}: camera drift at ({x}, {y})')
    if video:
        # The input clip starts 5 frames into the source.
        strip = frame[42:54]
        _, xs = np.nonzero((strip[:, :, 0] > 225) & (strip[:, :, 1] > 200))
        expected = 265.5 - 10 * abs((i + 5) % 40 - 20)
        if not len(xs) or abs(xs.mean() - expected) > 2:
            raise ValueError(f'frame {i}: wrong video position or source offset')


def frames(path, size, count, audio):
    """Verify stream timing and decode all frames, including alpha for transparent exports."""
    info = subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(path)])
    streams = json.loads(info)['streams']
    video, = [s for s in streams if s['codec_type'] == 'video']
    tracks = [s for s in streams if s['codec_type'] == 'audio']
    if ([video['width'], video['height']] != list(size) or video['avg_frame_rate'] != f'{FPS}/1'
            or int(video['nb_frames']) != count or abs(float(video['duration']) - count / FPS) > .001
            or len(tracks) != int(audio) or (audio and abs(float(tracks[0]['duration']) - count / FPS) > .03)):
        raise ValueError(f'invalid tracks, dimensions or duration: {path.name}')
    channels = 4 if path.suffix == '.mov' else 3
    nbytes = size[0] * size[1] * channels
    with subprocess.Popen(['ffmpeg', '-v', 'error', '-xerror', '-threads', '1', '-i', str(path),
                           '-fps_mode', 'passthrough', '-pix_fmt', 'rgba' if channels == 4 else 'rgb24',
                           '-f', 'rawvideo', '-'], stdout=subprocess.PIPE) as pipe:
        for i in range(count):
            data = pipe.stdout.read(nbytes)
            if len(data) != nbytes:
                raise ValueError(f'incomplete frame {i}')
            yield np.frombuffer(data, np.uint8).reshape(size[1], size[0], channels)
        if pipe.stdout.read(1) or pipe.wait():
            raise ValueError('extra frames or decoder error')


def compare(frame, ref, name, i):
    """Catch local losses such as a missing diacritic as well as overall color shifts."""
    if np.array_equal(frame, ref):
        return
    delta = np.abs(frame.astype(np.int16) - ref)
    changed = delta.max(axis=2) > 24
    tiles = np.add.reduceat(np.add.reduceat(changed, np.arange(0, len(frame), 16), axis=0),
                            np.arange(0, frame.shape[1], 16), axis=1)
    if delta.mean() > 1 or tiles.max() >= 8:
        diff = np.minimum(delta * 4, 255).astype(np.uint8)
        if diff.shape[2] == 4:
            diff = np.maximum(diff[:, :, :3], diff[:, :, 3:])
        target = OUT / f'{name}-{i}-diff.png'
        Image.fromarray(np.hstack((ref[:, :, :3], frame[:, :, :3], diff))).save(target)
        raise ValueError(f'frame {i} ({i / FPS:.2f}s), mean {delta.mean():.3f}, '
                         f'{tiles.max()} changed pixels in one tile, see {target}')


def samples(path):
    """Decode audio to compare content and stereo balance across range cuts."""
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-vn', '-ac', '2',
                                    '-ar', '48000', '-f', 'f32le', '-'])
    return np.frombuffer(data, '<f4').reshape(-1, 2)


def validate(name, project, check):
    """Reject invalid candidates even when deliberately replacing an approved video."""
    output = project['output']
    path = Path(output['path'])
    reference = REF / path.name
    count = frame_count(project)
    audio = bool(project['media']['audios'])
    args = project['captions'][0]['output'], count, audio
    if check and not reference.exists():
        raise ValueError(f'missing reference {reference}')
    expected = frames(reference, *args) if check else None
    visible, moving = set(), False
    for i, frame in enumerate(frames(path, *args)):
        if name == 'qaf-edges':
            variant, phase = divmod(i, 40)
            if phase == 0 and frame.max() > 25:
                raise ValueError(f'frame {i}: visible text or verse marker before entrance {variant}')
            if variant == 30 and phase in (1, 39) and frame.max() < 30:
                raise ValueError(f'frame {i}: idle interval in Center Out')
        if name == 'progressive-ink' and i == 360 and frame[:90].max() > 25:
            raise ValueError(f'frame {i}: verse number visible outside the final word timing')
        if name == 'progressive-ink' and i < 40:
            # At 10 fps the first two frames include the delay. Both scripts must move
            # on every subsequent frame, in opposite time order for the exit.
            area = np.array([np.count_nonzero(band[:, :, 0] > 80) for band in np.vsplit(frame, 2)])
            if i % 10 >= 2 and np.any((area - previous) * (-1 if i // 10 % 2 else 1) <= 0):
                raise ValueError(f'frame {i}: Progressive Ink stopped or reversed during the sweep')
            previous = area
        if name in ('image', 'video', 'environment-00'):
            check_background(frame, i, name == 'video')
        if name.startswith('environment-') and name != 'environment-00' and i in (3, 12, 21):
            # Ignore the caption band. Check depth before introducing yaw and lens changes.
            view = np.vstack((frame[:55], frame[-55:])).astype(np.int16)
            if i != 3 and np.count_nonzero(np.abs(view - previous) > 5) < 60:
                raise ValueError(f'frame {i}: environment did not react to camera motion')
            previous = view
        if name == 'video-pan' and i == count - 1 and np.all(frame[20, 20] > 220):
            raise ValueError('explicit camera pan did not move the background')
        if name == 'transitions' and i in (2, 10, 18):
            # The first transition mixes blue and orange at the one-second cut.
            r, _, b = frame[80, 40].astype(int)
            if (i == 2 and b - r < 60) or (i == 10 and abs(r - b) > 60) or (i == 18 and r - b < 60):
                raise ValueError(f'frame {i}: expected a blue-to-orange cross dissolve')
        if name == 'verse-portrait':
            verse_check(frame, i)
        if name == 'verse-3d' and i % 20 == 18:
            red, green = frame[:, :, 0], frame[:, :, 1]
            ny, nx = np.nonzero((red > 150) & (green < 115))
            ty, tx = np.nonzero(green > 160)
            if not len(nx) or not len(tx) or nx.max() >= tx.min() or not ty.min() < ny.mean() < ty.max():
                raise ValueError(f'frame {i}: verse number missing or detached from the final word')
            height = ny.max() - ny.min() + 1
            if (i // 20) % 2 == 0:
                short_height = height
            elif abs(height - short_height) > 3:
                raise ValueError(f'frame {i}: verse length changed numeral height from {short_height} to {height}')
        if name.startswith('numbers-'):
            shots = project['captions']
            check_translation(frame, i, name, shots[i * len(shots) // count])
        if name in ('orbit-free', 'orbit-resolved'):
            check_orbit(frame, i, name == 'orbit-resolved')
        if name == 'media-gaps':
            if i in (8, 9, 30, 31):
                if frame[:60].max() > 15 or frame[60:120].max() < 150:
                    raise ValueError(f'frame {i}: stale video or missing subtitles in gap')
            else:
                # The orange chart moves in reverse. The final clip has no five-frame offset.
                source = i if i < 20 else 30 - i if i < 30 else i - 37
                check_background(frame, source, not 10 <= i < 20)
                if (frame[9, 70, 0] > 150) != (20 <= i < 30):
                    raise ValueError(f'frame {i}: wrong video after cut')
        # An active effect can still be obscured by a later word's background.
        if (name, i) in {('stack-shared', 22), ('stack-wave', 22), ('stack-spiral', 14), ('stack-madd', 4)}:
            r, g, b = frame.astype(np.int16).transpose(2, 0, 1)
            cyan = (g - r > 78) & (b - r > 92) & (b > 150) & (g > 145)
            xs = np.flatnonzero(cyan[cyan.sum(axis=1).argmax()])
            if len(xs) < 40 or np.diff(xs).max() > 2:
                raise ValueError(f'frame {i}: progressive underline missing or interrupted')
        if (name == 'duet-cut' and 18 <= i <= 22) or (name == 'outline' and i == 35):
            # The cream stroke must cross the join both at rest and at full stretch.
            join = frame[93:101, 86:90] if name == 'outline' else frame[115:130, 346:364]
            if not (join.min(axis=(1, 2)) > 145).any():
                raise ValueError(f'frame {i}: broken Madd Stretch join')
        if name == 'stack-tunnel' and i == 22:
            r, g, b = frame.astype(np.int16).transpose(2, 0, 1)
            letters = np.flatnonzero(((r > 210) & (g > 210) & (b > 145)).any(axis=1))
            orange = (r > 188) & (r - g > 60) & (g - b > 21)
            rows = np.flatnonzero(orange.sum(axis=1) > 180)
            if not len(letters) or not len(rows) or rows[0] <= letters[-1]:
                raise ValueError(f'frame {i}: inline underline missing or crossing Arabic glyphs')
        if frame[:, :, :3].max() > 32:
            visible.add(i // FPS)
        if output['alpha'] and i == count - 1 and (frame[:, :, 3].min() > 5 or frame[:, :, 3].max() < 240):
            raise ValueError('invalid alpha channel')
        if not i:
            first = frame
        elif not moving and np.abs(frame.astype(np.int16) - first).max() > 30:
            moving = True
        if name in ('background', 'border'):
            if i % FPS == 0:
                panels = []
            panels.append(frame.astype(np.int16))
            if i % FPS == FPS - 1 and np.count_nonzero(np.ptp(panels, axis=0) > 10) < 60:
                raise ValueError(f'variant {i // FPS}: inactive panel')
        if name == 'audio-ranges' and frame.max() < 50:
            raise ValueError(f'waveform missing at frame {i}')
        if expected:
            compare(frame, next(expected), name, i)
    if expected:
        next(expected, None)
    if len(visible) != (count + FPS - 1) // FPS:
        raise ValueError(f'empty shots: {sorted(set(range((count + FPS - 1) // FPS)) - visible)}')
    if name in ('video', 'layers', 'transitions', 'audio-ranges', 'arabic-3d', 'translation-3d') and not moving:
        raise ValueError('motion missing')
    if audio:
        sound = samples(path)
        if len(sound) < 48000 * count / FPS - 1024 or np.abs(sound).max() < .01:
            raise ValueError('missing or silent audio')
        if check:
            other = samples(reference)
            if sound.shape != other.shape or np.sqrt(np.mean((sound - other) ** 2)) > .002:
                raise ValueError('audio differs')
    return count


def main():
    """Generate candidates, compare against references, or approve reviewed files by name."""
    os.chdir(ROOT)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['list', 'check', 'render', 'approve'])
    parser.add_argument('projects', nargs='*')
    parser.add_argument('--shard', type=int, nargs=2, metavar=('INDEX', 'TOTAL'),
                        help='list or check one balanced group of projects (1-based)')
    parser.add_argument('--all', action='store_true', help='approve the full reviewed suite')
    args = parser.parse_args()
    approving = args.action == 'approve'
    if args.shard and args.action not in ('list', 'check'):
        parser.error('--shard is only for list and check')
    if args.all and (not approving or args.projects):
        parser.error('--all is only for approving the complete suite')
    if approving and (not (args.projects or args.all) or os.getenv('CI')):
        parser.error('approve requires explicit project names or --all outside CI')
    inputs = export(args.projects, args.action in ('check', 'render'), args.shard)
    if args.action == 'list':
        print(*inputs, sep='\n')
        print(f'{len(inputs)} projects')
        return
    failed = []
    total = 0
    for name, project in inputs.items():
        try:
            total += validate(name, project, args.action == 'check')
            if args.action != 'check':
                path = Path(project['output']['path'])
                stamp = path.with_suffix('.sha256')
                digest = hashlib.sha256(path.read_bytes()).hexdigest()
                if approving:
                    if stamp.read_text(encoding='ascii') != digest:
                        raise ValueError('candidate changed since render')
                else:
                    stamp.write_text(digest, encoding='ascii')
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            print(f'FAIL {name}: {error}', file=sys.stderr)
            failed.append(name)
    if failed:
        sys.exit(f'Failed: {", ".join(failed)}')
    if approving:
        REF.mkdir(parents=True, exist_ok=True)
        for project in inputs.values():
            shutil.copy2(project['output']['path'], REF)
    print(f'{args.action}: {len(inputs)} videos, {total} frames. {REF if approving else OUT}')


if __name__ == '__main__':
    main()
