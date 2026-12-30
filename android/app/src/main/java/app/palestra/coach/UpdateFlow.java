package app.palestra.coach;

/** In-process serialized update lifecycle. A completed download never authorizes an install by itself. */
final class UpdateFlow {
    enum Click{NONE,DOWNLOAD,INSTALL}
    enum Stage{IDLE,DOWNLOADING,CANCELLING,READY,INSTALLING,HANDED_OFF,ERROR}
    static final class Snapshot {
        final Stage stage;
        final UpdateCatalog.Release release;
        final int percent;
        final String message;
        Snapshot(Stage stage,UpdateCatalog.Release release,int percent,String message){
            this.stage=stage;this.release=release;this.percent=percent;this.message=message;
        }
        boolean busy(){return stage==Stage.DOWNLOADING||stage==Stage.CANCELLING||stage==Stage.INSTALLING||stage==Stage.HANDED_OFF;}
        boolean readyFor(UpdateCatalog.Release r){return stage==Stage.READY&&release!=null&&release.sameAs(r);}
    }
    private long generation;
    private boolean handoffPaused;
    private Snapshot state=new Snapshot(Stage.IDLE,null,0,"");
    synchronized Snapshot snapshot(){return state;}
    private void set(Stage stage,int percent,String message){
        state=new Snapshot(stage,state.release,percent,message);
    }
    /** The button the user saw, not a newly arrived worker state, decides consent. */
    synchronized Click click(UpdateCatalog.Release shown,boolean installShown,UpdateCatalog.Release fresh){
        if(shown==null||!shown.sameAs(fresh)||state.busy())return Click.NONE;
        if(installShown)return state.readyFor(shown)?Click.INSTALL:Click.NONE;
        return state.readyFor(shown)?Click.NONE:Click.DOWNLOAD;
    }
    synchronized long beginDownload(UpdateCatalog.Release release){
        if(release==null||state.busy())return 0;
        state=new Snapshot(Stage.DOWNLOADING,release,0,"Verifica rilascio e checksum…");
        return ++generation;
    }
    synchronized boolean progress(long id,int percent,String message){
        if(id!=generation||state.stage!=Stage.DOWNLOADING)return false;
        set(Stage.DOWNLOADING,Math.max(state.percent,Math.min(99,percent)),message);
        return true;
    }
    synchronized boolean cancel(){
        if(state.stage!=Stage.DOWNLOADING)return false;
        set(Stage.CANCELLING,state.percent,"Annullamento del download…");
        return true;
    }
    synchronized boolean cancelled(long id){return id!=generation||state.stage==Stage.CANCELLING;}
    synchronized boolean finishCancellation(long id){
        if(id!=generation||state.stage!=Stage.CANCELLING)return false;
        set(Stage.IDLE,0,"Download annullato.");
        return true;
    }
    synchronized boolean verified(long id){
        if(id!=generation||state.stage!=Stage.DOWNLOADING)return false;
        set(Stage.READY,100,"Firma e SHA-256 verificati. Tocca Installa aggiornamento.");
        return true;
    }
    synchronized long beginInstall(UpdateCatalog.Release release,boolean foreground){
        if(!foreground||!state.readyFor(release))return 0;
        set(Stage.INSTALLING,100,"Nuova verifica prima dell'installazione…");
        return ++generation;
    }
    static boolean sameForeground(boolean foreground,long clickedEpoch,long observedEpoch){
        return foreground&&clickedEpoch==observedEpoch;
    }
    synchronized boolean handoff(long id,boolean foreground,long clickedEpoch,long observedEpoch){
        if(id!=generation||state.stage!=Stage.INSTALLING||!sameForeground(foreground,clickedEpoch,observedEpoch))return false;
        handoffPaused=false;
        set(Stage.HANDED_OFF,100,"Conferma l'installazione in Android.");
        return true;
    }
    synchronized boolean pauseHandoff(){
        if(state.stage!=Stage.HANDED_OFF)return false;
        handoffPaused=true;return true;
    }
    synchronized boolean finishHandoff(){
        if(state.stage!=Stage.HANDED_OFF||!handoffPaused)return false;
        handoffPaused=false;
        set(Stage.IDLE,0,"Se l’installazione non è terminata, puoi riprovare il download.");
        return true;
    }
    synchronized boolean returnToReady(long id,String message){
        if(id!=generation||state.stage!=Stage.INSTALLING)return false;
        set(Stage.READY,100,message);
        return true;
    }
    synchronized boolean error(long id,String message){
        if(id!=generation||state.stage==Stage.IDLE||state.stage==Stage.CANCELLING||state.stage==Stage.ERROR)return false;
        set(Stage.ERROR,0,message);
        return true;
    }
    synchronized void clearIfIdle(){
        if(!state.busy()){generation++;state=new Snapshot(Stage.IDLE,null,0,"");}
    }
}
