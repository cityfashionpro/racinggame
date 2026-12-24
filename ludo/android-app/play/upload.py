#!/usr/bin/env python3
"""Ludo Adda: put one .aab on a Google Play track through the Play Developer API (v3).

Used by .github/workflows/ludo-play.yml. The key is a Google Cloud service account that the app's owner
invited in Play Console (Users and permissions) and saved as the GitHub secret PLAY_SERVICE_ACCOUNT_JSON.
It never leaves GitHub's private settings and is never printed.

    python3 upload.py --aab app.aab --track internal --status draft --name 1.2.5 [--notes-bn ... --notes-en ...]

status "draft" leaves the release waiting in Play Console for the owner to roll it out (and, for a
production or testing track that needs it, to send it for review). "completed" rolls it out at once,
which only makes sense on the internal testing track.
"""
import argparse, json, os, sys, time
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

PKG = 'com.ludoadda.game'
BASE = os.environ.get('PLAY_API_BASE', 'https://androidpublisher.googleapis.com')   # tests point this at a fake
SCOPE = 'https://www.googleapis.com/auth/androidpublisher'


def token():
    raw = os.environ.get('PLAY_SERVICE_ACCOUNT_JSON', '').strip()
    if os.environ.get('PLAY_FAKE_TOKEN'):          # tests only
        return os.environ['PLAY_FAKE_TOKEN']
    if not raw:
        sys.exit('PLAY_SERVICE_ACCOUNT_JSON is empty: add it in GitHub > Settings > Secrets and variables > Actions')
    try:
        info = json.loads(raw)
    except ValueError:
        sys.exit('PLAY_SERVICE_ACCOUNT_JSON is not the JSON key file (paste the whole file)')
    creds = service_account.Credentials.from_service_account_info(info, scopes=[SCOPE])
    creds.refresh(Request())
    return creds.token


def call(s, method, url, **kw):
    r = s.request(method, url, timeout=kw.pop('timeout', 120), **kw)
    if r.status_code >= 300:
        try:
            msg = r.json().get('error', {}).get('message', r.text)
        except ValueError:
            msg = r.text
        raise RuntimeError(f'{method} {url.split("/applications/")[-1]} -> {r.status_code}: {msg[:600]}')
    return r.json() if r.content else {}


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--aab', required=True)
    a.add_argument('--track', default='internal')
    a.add_argument('--status', default='draft', choices=['draft', 'completed'])
    a.add_argument('--name', default='')
    a.add_argument('--notes-bn', default='')
    a.add_argument('--notes-en', default='')
    o = a.parse_args()

    s = requests.Session()
    s.headers['Authorization'] = 'Bearer ' + token()
    app = f'{BASE}/androidpublisher/v3/applications/{PKG}'

    edit = call(s, 'POST', f'{app}/edits', json={})['id']
    print('edit opened')
    with open(o.aab, 'rb') as f:
        up = call(s, 'POST', f'{BASE}/upload/androidpublisher/v3/applications/{PKG}/edits/{edit}/bundles',
                  params={'uploadType': 'media'}, data=f,
                  headers={'Content-Type': 'application/octet-stream'}, timeout=900)
    vc = str(up['versionCode'])
    print('bundle uploaded, version code', vc)

    rel = {'versionCodes': [vc], 'status': o.status}
    if o.name:
        rel['name'] = o.name
    notes = [n for n in ({'language': 'bn-BD', 'text': o.notes_bn[:500]}, {'language': 'en-US', 'text': o.notes_en[:500]}) if n['text']]
    if notes:
        rel['releaseNotes'] = notes
    body = {'track': o.track, 'releases': [rel]}
    try:
        call(s, 'PUT', f'{app}/edits/{edit}/tracks/{o.track}', json=body)
    except RuntimeError as e:
        if notes and 'language' in str(e).lower():      # a language the store listing doesn't have yet
            rel.pop('releaseNotes'); call(s, 'PUT', f'{app}/edits/{edit}/tracks/{o.track}', json=body)
        else:
            raise
    print(f'track {o.track}: version {vc} as {o.status}')

    try:
        call(s, 'POST', f'{app}/edits/{edit}:commit')
    except RuntimeError as e:
        # an app whose changes Play Console sends for review by hand: save the release without sending it
        if 'changesNotSentForReview' in str(e):
            call(s, 'POST', f'{app}/edits/{edit}:commit', params={'changesNotSentForReview': 'true'})
        else:
            raise
    print('saved in Play Console')


if __name__ == '__main__':
    try:
        main()
    except RuntimeError as e:
        print('::error::' + str(e))
        sys.exit(1)
