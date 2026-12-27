import base64,json,pathlib,urllib.request,sys
auth=json.loads(base64.b64decode(''.join((pathlib.Path.home()/'.cloudflared/cert.pem').read_text().splitlines()[1:-1])))
def api(path,data=None):
 req=urllib.request.Request('https://api.cloudflare.com/client/v4/'+path,headers={'Authorization':'Bearer '+auth['apiToken'],'Content-Type':'application/json'},data=json.dumps(data).encode() if data else None,method='PUT' if data else 'GET')
 return json.load(urllib.request.urlopen(req))['result']
host='ttweaks.remoth.net'
path='accounts/'+auth['accountID']+'/cfd_tunnel/7f495263-1b6a-403f-80f7-94ed3b0c704e/configurations'
config=api(path)['config']
rules=config['ingress']
print([r.get('hostname') for r in rules])
if '--add' in sys.argv:
 assert rules[-1].get('hostname') is None
 if '--backup' in sys.argv:
  index=next(i for i,r in enumerate(rules) if r.get('hostname')==host and not r.get('path'))
  assert not any(r.get('hostname')==host and 'backup' in r.get('path','') for r in rules)
  rules.insert(index,dict(hostname=host,path='^/backup$',service='http://localhost:32848'))
 elif '--test' in sys.argv:
  index=next(i for i,r in enumerate(rules) if r.get('hostname')==host and not r.get('path'))
  assert not any(r.get('hostname')==host and 'ryd-branch' in r.get('path','') for r in rules)
  rules.insert(index,dict(hostname=host,path='^/ryd-branch(/.*)?$',service='http://localhost:32847'))
 else:
  assert not any(r.get('hostname')==host for r in rules)
  rules.insert(-1,dict(hostname=host,service='http://localhost:32846'))
 assert api(path,{'config':config})['config']['ingress']==rules
else:
 zone='zones/'+auth['zoneID']
 print(api(zone)['name'],len(api(zone+'/dns_records?name='+host)))
